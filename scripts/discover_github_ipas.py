#!/usr/bin/env python3
"""自动在 GitHub 检索并校验真实挂载 .ipa / .tipa 安装包的合规活跃开源 iOS 项目。"""

from __future__ import annotations

import concurrent.futures
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

ROOT_DIR = Path(__file__).resolve().parent.parent
SOURCES_PATH = ROOT_DIR / "data" / "sources.json"
OUTPUT_PATH = ROOT_DIR / "public" / "data" / "discovered_apps.json"

GITHUB_API = "https://api.github.com"
REQUEST_TIMEOUT = 9
MAX_NOTES_LENGTH = 500
MAX_CANDIDATES = 520
TARGET_MAX_APPS = 280
MIN_STARS = 5
ACTIVE_DAYS = 1095  # 3 年内活跃更新

# 严格合规黑名单：排除网络代理/翻墙工具及商业盗版修改关键词
BANNED_KEYWORDS = (
    "vpn",
    "proxy",
    "clash",
    "v2ray",
    "sing-box",
    "singbox",
    "shadowrocket",
    "hiddify",
    "trojan",
    "xray",
    "nekobox",
    "karing",
    "mihomo",
    "shadowsocks",
    "wireguard",
    "tailscale",
    "warp",
    "surge",
    "loon",
    "quantumult",
    "stash",
    "passwall",
    "openwrt",
    "crack",
    "pirate",
    "hack",
    "cheat",
    "uyou",
    "ytlite",
    "eevee",
    "spotify",
    "tiktok",
    "instagram",
    "youtube",
    "bhtwitter",
    "enmity",
    "decrypt",
    "ipa-decrypt",
    "decrypted",
    "modded",
    "tweaked",
    "plus-plus",
    "dyl",
    "bhinsta",
    "regram",
    "rocket",
    "cercube",
    "apollopatcher",
    "wuxu",
    "swaggyp36000",
    "appdb",
    "signulous",
    "scarlet",
    "trollstore-ipas",
    "unsigned-ipa-cn",
    "unsigned-ipa",
    "ipa-cn",
    "砸壳",
    "decrypted-ipa",
    "cracked",
    "ipa-library",
    "ipas-repo",
    "spammer",
    "flooder",
    "airtroller",
    "rickroll",
    "god-of-war-3-ios",
    "nsfw",
    "porn",
    "hentai",
)

SEARCH_QUERIES = [
    ("topic:trollstore stars:>5", "stars", 2),
    ("topic:sideload stars:>5", "stars", 1),
    ("topic:sideloading stars:>5", "stars", 1),
    ("topic:altstore stars:>5", "stars", 1),
    ("topic:ipa stars:>5", "stars", 2),
    ("topic:tipa stars:>3", "stars", 1),
    ("topic:playcover stars:>3", "stars", 1),
    ("topic:ios-emulator stars:>3", "stars", 1),
    ("trollstore in:name,description stars:>5", "stars", 2),
    ("tipa in:name,description stars:>3", "stars", 1),
    ("unsigned ipa in:description stars:>5", "stars", 1),
    ("ios ipa in:description stars:>5", "stars", 2),
    ("emulator ios ipa stars:>5", "stars", 1),
    ("flutter ios ipa stars:>15", "stars", 1),
    ("swiftui ios ipa stars:>10", "stars", 1),
    ("ios ipa updated stars:>10", "updated", 1),
]

CATEGORY_RULES = [
    ("模拟器", ("emulator", "emu", "psp", "gba", "nds", "nes", "snes", "ps1", "ps2", "wii", "gamecube", "arcade", "mame", "retro", "3ds", "n64", "dos", "模拟器")),
    ("游戏移植", ("game", "minecraft", "diablo", "doom", "quake", "rpg", "port", "launcher", "unity", "godot", "游戏", "移植")),
    ("影音阅读", ("video", "player", "music", "audio", "podcast", "manga", "comic", "anime", "reader", "book", "epub", "novel", "bilibili", "jellyfin", "plex", "media", "视频", "音乐", "漫画", "阅读", "番剧", "弹幕")),
]


def resolve_token() -> str:
    env_token = os.environ.get("GITHUB_TOKEN", "").strip()
    if env_token:
        return env_token
    for gh_bin in ("gh", r"C:\Users\zhang\scoop\shims\gh.exe"):
        try:
            out = subprocess.check_output(
                [gh_bin, "auth", "token"],
                stderr=subprocess.DEVNULL,
                text=True,
                timeout=5,
            ).strip()
            if out:
                return out
        except Exception:
            continue
    return ""


def build_session(token: str) -> requests.Session:
    session = requests.Session()
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "IPAFetch-Discoverer/0.5.2",
        "Connection": "close",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    session.headers.update(headers)
    retry = Retry(
        total=3,
        connect=3,
        read=3,
        backoff_factor=0.6,
        status_forcelist=(500, 502, 503, 504),
        allowed_methods=frozenset(["GET"]),
    )
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session


def is_banned(repo_full: str, description: str, topics: list[str]) -> bool:
    blob = " ".join([repo_full, description, " ".join(topics)]).lower()
    # 词边界匹配常见短词，避免误伤正常英文单词
    for kw in BANNED_KEYWORDS:
        if len(kw) <= 3:
            if re.search(rf"(?<![a-z0-9]){re.escape(kw)}(?![a-z0-9])", blob):
                return True
        elif kw in blob:
            return True
    return False


def classify_repo(repo_full: str, description: str, topics: list[str]) -> str:
    blob = " ".join([repo_full, description, " ".join(topics)]).lower()
    for category, keywords in CATEGORY_RULES:
        if any(k in blob for k in keywords):
            return category
    return "实用工具"


def clean_notes(raw: str | None) -> str:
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


def detect_platforms(assets: list[dict[str, Any]], topics: list[str], desc: str) -> list[str]:
    has_tipa = any(a["format"] == "tipa" for a in assets)
    has_ipa = any(a["format"] == "ipa" for a in assets)
    blob = (" ".join(topics) + " " + desc).lower()
    platforms: list[str] = []
    if has_ipa:
        platforms.append("侧载")
    if has_tipa or "trollstore" in blob:
        platforms.append("TrollStore")
    if "playcover" in blob:
        platforms.append("PlayCover")
    if not platforms:
        platforms.append("侧载")
    return platforms[:3]


def search_candidates(
    session: requests.Session,
    curated_repos: set[str],
) -> list[dict[str, Any]]:
    cutoff = datetime.now(timezone.utc) - timedelta(days=ACTIVE_DAYS)
    seen: set[str] = set(curated_repos)
    candidates: list[dict[str, Any]] = []

    for query, sort, pages in SEARCH_QUERIES:
        if len(candidates) >= MAX_CANDIDATES:
            break
        for page in range(1, pages + 1):
            if len(candidates) >= MAX_CANDIDATES:
                break
            try:
                resp = session.get(
                    f"{GITHUB_API}/search/repositories",
                    params={
                        "q": query,
                        "sort": sort,
                        "order": "desc",
                        "per_page": 100,
                        "page": page,
                    },
                    timeout=REQUEST_TIMEOUT,
                )
                if resp.status_code in (403, 429):
                    print(f"[WARN] 搜索触发限流 HTTP {resp.status_code}，等待 8 秒后继续下一组", file=sys.stderr)
                    time.sleep(8)
                    break
                if resp.status_code != 200:
                    print(f"[WARN] 搜索 {query!r} p{page} HTTP {resp.status_code}", file=sys.stderr)
                    break
                items = resp.json().get("items") or []
                if not items:
                    break
                for item in items:
                    full_name = str(item.get("full_name") or "").strip()
                    key = full_name.lower()
                    if not full_name or key in seen:
                        continue
                    if item.get("archived") or item.get("disabled") or item.get("fork"):
                        continue
                    stars = int(item.get("stargazers_count") or 0)
                    if stars < MIN_STARS:
                        continue
                    pushed_raw = item.get("pushed_at") or item.get("updated_at") or ""
                    try:
                        pushed_dt = datetime.fromisoformat(pushed_raw.replace("Z", "+00:00"))
                        if pushed_dt < cutoff:
                            continue
                    except Exception:
                        pass
                    desc = str(item.get("description") or "").strip()
                    topics = [str(t) for t in (item.get("topics") or [])]
                    if is_banned(full_name, desc, topics):
                        continue
                    if re.search(r"(^|[-_/])(test|demo|sample|template|hello-?world)([-_/]|$)", key):
                        continue
                    seen.add(key)
                    candidates.append(item)
                time.sleep(1.2)
            except Exception as exc:
                print(f"[WARN] 搜索异常 {query!r} p{page}: {exc}", file=sys.stderr)
                break

    candidates.sort(key=lambda x: (-int(x.get("stargazers_count") or 0), str(x.get("full_name") or "")))
    return candidates[:MAX_CANDIDATES]


def inspect_candidate(token: str, item: dict[str, Any]) -> dict[str, Any] | None:
    repo = str(item["full_name"]).strip()
    session = build_session(token)
    try:
        resp = session.get(
            f"{GITHUB_API}/repos/{repo}/releases",
            params={"per_page": 3},
            timeout=REQUEST_TIMEOUT,
        )
        if resp.status_code != 200:
            return None
        releases = resp.json()
        if not isinstance(releases, list):
            return None

        chosen_release: dict[str, Any] | None = None
        chosen_assets: list[dict[str, Any]] = []
        for rel in releases:
            if not isinstance(rel, dict) or rel.get("draft"):
                continue
            matched: list[dict[str, Any]] = []
            for asset in rel.get("assets") or []:
                name = str(asset.get("name") or "")
                lower = name.lower()
                if not lower.endswith((".ipa", ".tipa")):
                    continue
                size = int(asset.get("size") or 0)
                dl = str(asset.get("browser_download_url") or "").strip()
                if size <= 0 or not dl.startswith("https://"):
                    continue
                matched.append(
                    {
                        "name": name,
                        "downloadUrl": dl,
                        "size": size,
                        "contentType": str(asset.get("content_type") or "application/octet-stream"),
                        "format": "tipa" if lower.endswith(".tipa") else "ipa",
                    }
                )
            if matched:
                chosen_release = rel
                chosen_assets = matched[:4]
                break

        if not chosen_release:
            return None

        desc = str(item.get("description") or "").strip()
        topics = [str(t) for t in (item.get("topics") or [])][:6]
        owner = item.get("owner") or {}
        owner_login = repo.split("/", 1)[0]
        avatar = str(owner.get("avatar_url") or f"https://github.com/{owner_login}.png?size=128")
        tag = str(chosen_release.get("tag_name") or "latest")
        release_name = str(chosen_release.get("name") or tag).strip() or tag
        repo_name = str(item.get("name") or repo.split("/", 1)[1]).strip()
        category = classify_repo(repo, desc, topics)
        if not desc or len(desc) < 6:
            desc = f"{repo_name} 开源 iOS 项目，提供 GitHub Releases 安装包。"

        slug = re.sub(r"[^a-z0-9-]+", "-", repo.lower()).strip("-")
        return {
            "id": f"disc-{slug}",
            "name": repo_name,
            "repo": repo,
            "repoUrl": str(item.get("html_url") or f"https://github.com/{repo}"),
            "category": category,
            "compatibility": "untested",
            "compatNotes": "由 GitHub 自动发现收录，尚未在 iDroid 上完成实测验证。",
            "tags": topics if topics else [category, "开源"],
            "platforms": detect_platforms(chosen_assets, topics, desc),
            "description": desc,
            "stars": int(item.get("stargazers_count") or 0),
            "iconUrl": avatar,
            "version": tag,
            "releaseName": release_name,
            "publishedAt": chosen_release.get("published_at") or chosen_release.get("created_at"),
            "releaseUrl": str(chosen_release.get("html_url") or f"https://github.com/{repo}/releases"),
            "releaseNotes": clean_notes(chosen_release.get("body")),
            "assets": chosen_assets,
            "fetchStatus": "ok",
        }
    except Exception:
        return None
    finally:
        session.close()


def main() -> int:
    token = resolve_token()
    curated_raw = []
    if SOURCES_PATH.exists():
        try:
            curated_raw = json.loads(SOURCES_PATH.read_text(encoding="utf-8"))
        except Exception:
            curated_raw = []
    curated_repos = {str(x.get("repo") or "").strip().lower() for x in curated_raw if isinstance(x, dict)}

    print(f"[INFO] 启动 GitHub 自动 IPA 发现，鉴权模式: {'TOKEN' if token else '匿名'}，已排除精选源 {len(curated_repos)} 个")
    session = build_session(token)
    try:
        candidates = search_candidates(session, curated_repos)
    finally:
        session.close()
    print(f"[INFO] 共收集候选仓库 {len(candidates)} 个，开始并发校验 Releases...")

    discovered: list[dict[str, Any]] = []
    workers = 16 if token else 4
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
        for res in ex.map(lambda c: inspect_candidate(token, c), candidates):
            if res is not None:
                discovered.append(res)

    discovered.sort(key=lambda x: (-int(x.get("stars") or 0), str(x.get("name") or "").lower()))
    discovered = discovered[:TARGET_MAX_APPS]

    if not discovered and OUTPUT_PATH.exists():
        print("[WARN] 本轮未发现新仓库，保留已有 discovered_apps.json", file=sys.stderr)
        return 0

    output = {
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "totalCount": len(discovered),
        "apps": discovered,
    }
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[DONE] 已生成 {OUTPUT_PATH}，自动收录 {len(discovered)} 款合规开源 IPA 项目")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
