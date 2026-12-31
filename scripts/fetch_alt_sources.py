#!/usr/bin/env python3
"""抓取 data/alt_sources.json 中预置的 AltStore / SideStore JSON 软件源并输出 public/data/repo_apps.json。"""

from __future__ import annotations

import concurrent.futures
import json
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

ROOT_DIR = Path(__file__).resolve().parent.parent
SOURCES_PATH = ROOT_DIR / "data" / "alt_sources.json"
OUTPUT_PATH = ROOT_DIR / "public" / "data" / "repo_apps.json"

REQUEST_TIMEOUT = 20
MAX_DESC_LENGTH = 500
MAX_VERSIONS_PER_APP = 15


def build_session() -> requests.Session:
    session = requests.Session()
    session.headers.update(
        {
            "Accept": "application/json,text/plain,*/*",
            "User-Agent": "IPAFetch-AltSource-Fetcher/0.2",
            "Connection": "close",
        }
    )
    retry = Retry(
        total=3,
        connect=3,
        read=3,
        backoff_factor=0.6,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=frozenset(["GET"]),
    )
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session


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


def clean_text(raw: Any, fallback: str = "", limit: int = MAX_DESC_LENGTH) -> str:
    text = str(raw or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text:
        return fallback
    if len(text) > limit:
        return text[:limit].rstrip() + "..."
    return text


def normalize_int(val: Any) -> int:
    try:
        num = int(val)
        return num if num > 0 else 0
    except Exception:
        return 0


def parse_version_item(raw: dict[str, Any]) -> dict[str, Any] | None:
    dl = str(raw.get("downloadURL") or "").strip()
    if not dl or not dl.startswith(("https://", "http://")):
        return None
    version = str(raw.get("version") or "unknown").strip() or "unknown"
    date = raw.get("date")
    date_str = str(date).strip() if date else None
    return {
        "version": version,
        "date": date_str,
        "localizedDescription": clean_text(raw.get("localizedDescription"), "暂无版本说明。"),
        "downloadURL": dl,
        "size": normalize_int(raw.get("size")),
    }


def normalize_app(raw: dict[str, Any]) -> dict[str, Any] | None:
    bundle_id = str(raw.get("bundleIdentifier") or "").strip()
    name = str(raw.get("name") or "").strip()
    if not name:
        return None

    versions: list[dict[str, Any]] = []
    raw_versions = raw.get("versions")
    if isinstance(raw_versions, list):
        for item in raw_versions:
            if isinstance(item, dict):
                parsed = parse_version_item(item)
                if parsed:
                    versions.append(parsed)

    top_dl = str(raw.get("downloadURL") or "").strip()
    top_version = str(raw.get("version") or "").strip()
    top_date = str(raw.get("versionDate")).strip() if raw.get("versionDate") else None
    top_desc = clean_text(raw.get("versionDescription"), "暂无版本说明。")
    top_size = normalize_int(raw.get("size"))

    if not versions and top_dl.startswith(("https://", "http://")):
        versions.append(
            {
                "version": top_version or "latest",
                "date": top_date,
                "localizedDescription": top_desc,
                "downloadURL": top_dl,
                "size": top_size,
            }
        )

    if not versions:
        return None

    versions = versions[:MAX_VERSIONS_PER_APP]
    latest = versions[0]

    download_url = top_dl if top_dl.startswith(("https://", "http://")) else latest["downloadURL"]
    version = top_version or latest["version"]
    version_date = top_date or latest["date"]
    version_desc = top_desc if top_desc != "暂无版本说明。" else latest["localizedDescription"]
    size = top_size if top_size > 0 else latest["size"]

    icon_url = str(raw.get("iconURL") or "").strip()
    if icon_url and not icon_url.startswith(("https://", "http://")):
        icon_url = ""

    tint = str(raw.get("tintColor") or "").strip()
    app: dict[str, Any] = {
        "bundleIdentifier": bundle_id or name.lower().replace(" ", "."),
        "name": name,
        "developerName": str(raw.get("developerName") or "开源社区").strip(),
        "localizedDescription": clean_text(raw.get("localizedDescription") or raw.get("subtitle"), f"{name} 开源或独立发布应用。"),
        "iconURL": icon_url,
        "version": version,
        "versionDate": version_date,
        "versionDescription": version_desc,
        "downloadURL": download_url,
        "size": size,
        "versions": versions,
    }
    if tint:
        app["tintColor"] = tint
    return app


def fetch_single_repo(source: dict[str, Any]) -> dict[str, Any]:
    url = str(source["url"]).strip()
    session = build_session()
    try:
        resp = session.get(url, timeout=REQUEST_TIMEOUT)
        if resp.status_code != 200:
            raise RuntimeError(f"HTTP {resp.status_code}")
        data = resp.json()
    finally:
        session.close()

    if not isinstance(data, dict):
        raise RuntimeError("返回内容不是合法 JSON 对象")

    raw_apps = data.get("apps")
    if not isinstance(raw_apps, list):
        raise RuntimeError("缺少 apps 数组字段")

    apps: list[dict[str, Any]] = []
    for item in raw_apps:
        if isinstance(item, dict):
            parsed = normalize_app(item)
            if parsed:
                apps.append(parsed)

    if not apps:
        raise RuntimeError("未能解析出有效下载链接的应用")

    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    repo_icon = str(data.get("iconURL") or "").strip()
    if not repo_icon and apps[0].get("iconURL"):
        repo_icon = apps[0]["iconURL"]
    if repo_icon and not repo_icon.startswith(("https://", "http://")):
        repo_icon = ""

    entry: dict[str, Any] = {
        "id": str(source["id"]),
        "name": str(data.get("name") or source.get("name") or source["id"]).strip(),
        "identifier": str(data.get("identifier") or source["id"]).strip(),
        "sourceUrl": url,
        "description": clean_text(source.get("description") or data.get("subtitle") or data.get("description"), "AltStore 兼容软件源"),
        "iconUrl": repo_icon,
        "website": str(data.get("website") or source.get("homepage") or "").strip() or None,
        "isPreset": True,
        "updatedAt": now_iso,
        "appsCount": len(apps),
        "apps": apps,
        "fetchStatus": "ok",
    }
    tint = str(data.get("tintColor") or "").strip()
    if tint:
        entry["tintColor"] = tint
    return entry


def make_error_repo(source: dict[str, Any], reason: str) -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    return {
        "id": str(source["id"]),
        "name": str(source.get("name") or source["id"]).strip(),
        "identifier": str(source["id"]),
        "sourceUrl": str(source["url"]).strip(),
        "description": clean_text(source.get("description"), "暂时无法获取该软件源内容。"),
        "iconUrl": "",
        "website": str(source.get("homepage") or "").strip() or None,
        "isPreset": True,
        "updatedAt": now_iso,
        "appsCount": 0,
        "apps": [],
        "fetchStatus": "error",
        "errorMessage": reason,
    }


def main() -> int:
    sources = load_json_file(SOURCES_PATH, None)
    if not isinstance(sources, list) or not sources:
        print(f"[ERROR] {SOURCES_PATH} 缺失或格式无效", file=sys.stderr)
        return 1

    old_index = load_json_file(OUTPUT_PATH, {})
    cached_by_id: dict[str, dict[str, Any]] = {}
    if isinstance(old_index, dict):
        for item in old_index.get("repos") or []:
            if isinstance(item, dict) and item.get("id"):
                cached_by_id[str(item["id"])] = item

    print(f"[INFO] 开始抓取 {len(sources)} 个预置 AltStore 软件源")
    repos: list[dict[str, Any]] = []
    failed_repos: list[dict[str, Any]] = []

    def process(source: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any] | None]:
        sid = str(source.get("id") or "")
        url = str(source.get("url") or "")
        try:
            entry = fetch_single_repo(source)
            print(f"[OK]   {entry['name']} ({entry['appsCount']} 款应用)")
            return entry, None
        except Exception as exc:
            reason = str(exc)
            print(f"[WARN] {url} 抓取失败: {reason}", file=sys.stderr)
            cached = cached_by_id.get(sid)
            if cached and cached.get("apps"):
                merged = dict(cached)
                merged["fetchStatus"] = "cached"
                merged["errorMessage"] = reason
                return merged, {"id": sid, "url": url, "reason": reason, "usedCache": True}
            return make_error_repo(source, reason), {"id": sid, "url": url, "reason": reason, "usedCache": False}

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        for entry, fail in executor.map(process, sources):
            repos.append(entry)
            if fail is not None:
                failed_repos.append(fail)

    total_apps = sum(int(r.get("appsCount") or 0) for r in repos)
    output = {
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "totalRepos": len(repos),
        "totalApps": total_apps,
        "failedRepos": failed_repos,
        "repos": repos,
    }

    atomic_write_json(OUTPUT_PATH, output)

    ok_count = sum(1 for r in repos if r.get("fetchStatus") == "ok")
    print(f"[DONE] 已生成 {OUTPUT_PATH}，成功 {ok_count}/{len(repos)} 个源，共 {total_apps} 款应用")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
