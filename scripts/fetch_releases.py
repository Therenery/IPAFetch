#!/usr/bin/env python3
"""抓取 data/sources.json 中开源 iOS 项目的 GitHub 元信息与最新 IPA/TIPA Release 资产。"""

from __future__ import annotations

import concurrent.futures
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

ROOT_DIR = Path(__file__).resolve().parent.parent
SOURCES_PATH = ROOT_DIR / "data" / "sources.json"
OUTPUT_PATH = ROOT_DIR / "public" / "data" / "apps.json"

GITHUB_API = "https://api.github.com"
DEFAULT_ASSET_PATTERN = re.compile(r"\.t?ipa$", re.IGNORECASE)
REQUEST_TIMEOUT = 15
RELEASE_LOOKBACK = 5
MAX_NOTES_LENGTH = 1500


def build_headers() -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "IPAFetch-Fetcher/0.2",
        "Connection": "close",
    }
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


class RateLimitError(RuntimeError):
    """GitHub API 硬限流异常，触发后停止无意义重试。"""


def build_session() -> requests.Session:
    session = requests.Session()
    session.headers.update(build_headers())
    retry = Retry(
        total=4,
        connect=4,
        read=4,
        backoff_factor=0.5,
        status_forcelist=(500, 502, 503, 504),
        allowed_methods=frozenset(["GET"]),
    )
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session


def check_rate_limit_error(resp: requests.Response, label: str) -> None:
    if resp.status_code == 429 or (
        resp.status_code == 403 and resp.headers.get("X-RateLimit-Remaining") == "0"
    ):
        reset_raw = resp.headers.get("X-RateLimit-Reset") or ""
        reset_hint = f"，重置时间戳 {reset_raw}" if reset_raw else ""
        raise RateLimitError(f"{label} 触发 GitHub 频率限制 HTTP {resp.status_code}{reset_hint}")


def atomic_write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.write("\n")
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def load_json_file(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"[WARN] 读取 {path} 失败: {exc}", file=sys.stderr)
        return default


def clean_release_notes(raw: str | None) -> str:
    if not raw:
        return "暂无更新说明。"
    text = raw.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"<!--.*?-->", "", text, flags=re.DOTALL)
    text = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if not text:
        return "暂无更新说明。"
    if len(text) > MAX_NOTES_LENGTH:
        return text[:MAX_NOTES_LENGTH].rstrip() + "..."
    return text


def choose_description(source: dict[str, Any], repo_description: str | None) -> str:
    custom = str(source.get("customDescription") or "").strip()
    raw = str(repo_description or "").strip()
    name = str(source.get("name") or "").strip().lower()
    repo_name = source.get("repo", "").split("/")[-1].strip().lower()

    if custom:
        return custom
    if not raw or len(raw) < 12 or raw.lower() in (name, repo_name):
        return f"{source.get('name', '开源应用')} 的开源 iOS 客户端。"
    return raw


def compile_asset_pattern(pattern_str: str | None) -> re.Pattern[str]:
    if not pattern_str:
        return DEFAULT_ASSET_PATTERN
    try:
        return re.compile(pattern_str)
    except re.error as exc:
        print(f"[WARN] 无效的正则 {pattern_str!r}，回退默认规则: {exc}", file=sys.stderr)
        return DEFAULT_ASSET_PATTERN


def extract_matching_assets(release: dict[str, Any], pattern: re.Pattern[str]) -> list[dict[str, Any]]:
    matched: list[dict[str, Any]] = []
    for asset in release.get("assets") or []:
        name = str(asset.get("name") or "")
        lower_name = name.lower()
        if not lower_name.endswith((".ipa", ".tipa")):
            continue
        if not pattern.search(name):
            continue
        download_url = asset.get("browser_download_url")
        if not download_url:
            continue
        asset_format = "tipa" if lower_name.endswith(".tipa") else "ipa"
        matched.append(
            {
                "name": name,
                "downloadUrl": str(download_url),
                "size": int(asset.get("size") or 0),
                "contentType": str(asset.get("content_type") or "application/octet-stream"),
                "format": asset_format,
            }
        )
    return matched


def fallback_icon_url(repo: str) -> str:
    owner = repo.split("/", 1)[0]
    return f"https://github.com/{owner}.png?size=128"


def fetch_with_retry(source: dict[str, Any]) -> dict[str, Any]:
    last_exc: Exception | None = None
    for attempt in range(3):
        session = build_session()
        try:
            return fetch_single_source(session, source)
        except RateLimitError:
            raise
        except Exception as exc:
            last_exc = exc
            if attempt == 2:
                raise
        finally:
            session.close()
    assert last_exc is not None
    raise last_exc


def fetch_single_source(
    session: requests.Session,
    source: dict[str, Any],
) -> dict[str, Any]:
    repo = source["repo"].strip()
    pattern = compile_asset_pattern(source.get("assetRegex"))

    repo_resp = session.get(f"{GITHUB_API}/repos/{repo}", timeout=REQUEST_TIMEOUT)
    check_rate_limit_error(repo_resp, f"仓库 {repo}")
    if repo_resp.status_code != 200:
        raise RuntimeError(f"仓库元信息请求失败 HTTP {repo_resp.status_code}")
    repo_data = repo_resp.json()

    rel_resp = session.get(
        f"{GITHUB_API}/repos/{repo}/releases",
        params={"per_page": RELEASE_LOOKBACK},
        timeout=REQUEST_TIMEOUT,
    )
    check_rate_limit_error(rel_resp, f"仓库 {repo} Releases")
    if rel_resp.status_code != 200:
        raise RuntimeError(f"Releases 列表请求失败 HTTP {rel_resp.status_code}")
    releases = rel_resp.json()
    if not isinstance(releases, list):
        raise RuntimeError("Releases 返回格式异常")

    chosen_release: dict[str, Any] | None = None
    chosen_assets: list[dict[str, Any]] = []
    for release in releases:
        if release.get("draft"):
            continue
        assets = extract_matching_assets(release, pattern)
        if assets:
            chosen_release = release
            chosen_assets = assets
            break

    if chosen_release is None:
        raise RuntimeError(f"最近 {RELEASE_LOOKBACK} 个 Release 中未找到匹配的 IPA/TIPA 文件")

    custom_icon = str(source.get("customIconUrl") or "").strip()
    owner = repo_data.get("owner") or {}
    avatar = custom_icon or owner.get("avatar_url") or fallback_icon_url(repo)
    tag = str(chosen_release.get("tag_name") or "unknown")
    release_name = str(chosen_release.get("name") or tag).strip() or tag

    entry: dict[str, Any] = {
        "id": source["id"],
        "name": source["name"],
        "repo": repo,
        "repoUrl": str(repo_data.get("html_url") or f"https://github.com/{repo}"),
        "category": source["category"],
        "compatibility": source["compatibility"],
        "compatNotes": source["compatNotes"],
        "tags": list(source.get("tags") or []),
        "platforms": list(source.get("platforms") or []),
        "description": choose_description(source, repo_data.get("description")),
        "stars": int(repo_data.get("stargazers_count") or 0),
        "iconUrl": str(avatar),
        "version": tag,
        "releaseName": release_name,
        "publishedAt": chosen_release.get("published_at") or chosen_release.get("created_at"),
        "releaseUrl": str(chosen_release.get("html_url") or f"https://github.com/{repo}/releases"),
        "releaseNotes": clean_release_notes(chosen_release.get("body")),
        "assets": chosen_assets,
        "fetchStatus": "ok",
    }
    if source.get("customDescription"):
        entry["customDescription"] = str(source["customDescription"]).strip()
    return entry


def make_error_entry(source: dict[str, Any], reason: str) -> dict[str, Any]:
    repo = source["repo"].strip()
    entry: dict[str, Any] = {
        "id": source["id"],
        "name": source["name"],
        "repo": repo,
        "repoUrl": f"https://github.com/{repo}",
        "category": source["category"],
        "compatibility": source["compatibility"],
        "compatNotes": source["compatNotes"],
        "tags": list(source.get("tags") or []),
        "platforms": list(source.get("platforms") or []),
        "description": choose_description(source, None),
        "stars": 0,
        "iconUrl": str(source.get("customIconUrl") or "").strip() or fallback_icon_url(repo),
        "version": "未知",
        "releaseName": "暂未获取",
        "publishedAt": None,
        "releaseUrl": f"https://github.com/{repo}/releases",
        "releaseNotes": "本次抓取失败，可稍后重试或直接前往 GitHub Releases 查看。",
        "assets": [],
        "fetchStatus": "error",
        "errorMessage": reason,
    }
    if source.get("customDescription"):
        entry["customDescription"] = str(source["customDescription"]).strip()
    return entry


def merge_cached_entry(cached: dict[str, Any], source: dict[str, Any], reason: str) -> dict[str, Any]:
    merged = dict(cached)
    merged["name"] = source["name"]
    merged["repo"] = source["repo"].strip()
    merged["category"] = source["category"]
    merged["compatibility"] = source["compatibility"]
    merged["compatNotes"] = source["compatNotes"]
    merged["tags"] = list(source.get("tags") or [])
    merged["platforms"] = list(source.get("platforms") or [])
    if source.get("customDescription"):
        merged["customDescription"] = str(source["customDescription"]).strip()
        merged["description"] = str(source["customDescription"]).strip()
    if source.get("customIconUrl"):
        merged["iconUrl"] = str(source["customIconUrl"]).strip()
    merged["fetchStatus"] = "cached"
    merged["errorMessage"] = reason
    return merged


def main() -> int:
    sources = load_json_file(SOURCES_PATH, None)
    if not isinstance(sources, list) or not sources:
        print(f"[ERROR] {SOURCES_PATH} 缺失或格式无效", file=sys.stderr)
        return 1

    old_index = load_json_file(OUTPUT_PATH, {})
    cached_by_id: dict[str, dict[str, Any]] = {}
    if isinstance(old_index, dict):
        for item in old_index.get("apps") or []:
            if isinstance(item, dict) and item.get("id"):
                cached_by_id[str(item["id"])] = item

    has_token = bool(os.environ.get("GITHUB_TOKEN", "").strip())
    print(f"[INFO] 开始抓取 {len(sources)} 个仓库，鉴权模式: {'GITHUB_TOKEN' if has_token else '匿名'}")

    apps: list[dict[str, Any]] = []
    failed_repos: list[dict[str, Any]] = []

    def process_source(source: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any] | None]:
        sid = str(source.get("id") or "")
        repo = str(source.get("repo") or "")
        try:
            entry = fetch_with_retry(source)
            print(f"[OK]   {repo} -> {entry['version']} ({len(entry['assets'])} 个安装包, {entry['stars']} stars)")
            return entry, None
        except Exception as exc:
            reason = str(exc)
            print(f"[WARN] {repo} 抓取失败: {reason}", file=sys.stderr)
            cached = cached_by_id.get(sid)
            if cached and cached.get("assets"):
                return merge_cached_entry(cached, source, reason), {
                    "id": sid,
                    "repo": repo,
                    "reason": reason,
                    "usedCache": True,
                }
            return make_error_entry(source, reason), {
                "id": sid,
                "repo": repo,
                "reason": reason,
                "usedCache": False,
            }

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as executor:
        for entry, fail in executor.map(process_source, sources):
            apps.append(entry)
            if fail is not None:
                failed_repos.append(fail)

    apps.sort(key=lambda item: (-int(item.get("stars") or 0), item.get("name", "").lower()))

    output = {
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "totalCount": len(apps),
        "failedRepos": failed_repos,
        "apps": apps,
    }

    atomic_write_json(OUTPUT_PATH, output)

    ok_count = sum(1 for a in apps if a.get("fetchStatus") == "ok")
    print(f"[DONE] 已生成 {OUTPUT_PATH}，成功 {ok_count}/{len(apps)}，失败 {len(failed_repos)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
