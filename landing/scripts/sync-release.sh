#!/usr/bin/env bash
set -euo pipefail

# 用法：
#   ./scripts/sync-release.sh            # 拉取 GitHub latest Release
#   ./scripts/sync-release.sh v0.6.2     # 拉取指定标签 Release
# 可选环境变量：
#   GITHUB_REPO=Therenery/IPAFetch
#   GITHUB_PROXY=https://你的加速前缀/   # 默认空，不硬编码任何代理
#   GITHUB_TOKEN=ghp_xxx                 # 可选，避免 API 限流

REPO="${GITHUB_REPO:-Therenery/IPAFetch}"
TAG="${1:-latest}"
PROXY="${GITHUB_PROXY:-}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LANDING_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DOWNLOADS_DIR="${LANDING_DIR}/downloads"
TMP_DIR="$(mktemp -d)"

trap 'rm -rf "${TMP_DIR}"' EXIT

mkdir -p "${DOWNLOADS_DIR}"

if [ "${TAG}" = "latest" ]; then
  API_URL="https://api.github.com/repos/${REPO}/releases/latest"
else
  API_URL="https://api.github.com/repos/${REPO}/releases/tags/${TAG}"
fi

echo "[INFO] 正在查询 ${REPO} (${TAG}) ..."

CURL_ARGS=(-fsSL --retry 3 --connect-timeout 15 --max-time 60 -H "Accept: application/vnd.github+json" -H "User-Agent: IPAFetch-LandingSync/1.0")
if [ -n "${GITHUB_TOKEN:-}" ]; then
  CURL_ARGS+=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
fi

RELEASE_META_FILE="${TMP_DIR}/release_api.json"
curl "${CURL_ARGS[@]}" "${API_URL}" > "${RELEASE_META_FILE}"

# 优先使用 jq，若未安装则回退 python3
parse_meta() {
  if command -v jq >/dev/null 2>&1; then
    jq -r "$1" "${RELEASE_META_FILE}"
  elif command -v python3 >/dev/null 2>&1; then
    python3 - "${RELEASE_META_FILE}" "$1" <<'PY'
import json, sys
data = json.load(open(sys.argv[1], encoding='utf-8'))
expr = sys.argv[2]
if expr == 'tag':
    print(data.get('tag_name', ''))
elif expr == 'date':
    print((data.get('published_at') or '')[:10])
elif expr == 'apk_name':
    items = [a for a in data.get('assets', []) if a.get('name', '').lower().endswith('.apk')]
    print(items[0]['name'] if items else '')
elif expr == 'apk_url':
    items = [a for a in data.get('assets', []) if a.get('name', '').lower().endswith('.apk')]
    print(items[0]['browser_download_url'] if items else '')
elif expr == 'ipa_name':
    items = [a for a in data.get('assets', []) if a.get('name', '').lower().endswith('.ipa')]
    print(items[0]['name'] if items else '')
elif expr == 'ipa_url':
    items = [a for a in data.get('assets', []) if a.get('name', '').lower().endswith('.ipa')]
    print(items[0]['browser_download_url'] if items else '')
PY
  else
    echo "[ERROR] 需要安装 jq 或 python3 以解析 Release 元数据" >&2
    exit 1
  fi
}

if command -v jq >/dev/null 2>&1; then
  RESOLVED_TAG="$(parse_meta '.tag_name // ""')"
  RELEASE_DATE="$(parse_meta '(.published_at // "")[0:10]')"
  APK_NAME="$(parse_meta '([.assets[] | select(.name | ascii_downcase | endswith(".apk"))][0].name) // ""')"
  APK_URL="$(parse_meta '([.assets[] | select(.name | ascii_downcase | endswith(".apk"))][0].browser_download_url) // ""')"
  IPA_NAME="$(parse_meta '([.assets[] | select(.name | ascii_downcase | endswith(".ipa"))][0].name) // ""')"
  IPA_URL="$(parse_meta '([.assets[] | select(.name | ascii_downcase | endswith(".ipa"))][0].browser_download_url) // ""')"
else
  RESOLVED_TAG="$(parse_meta 'tag')"
  RELEASE_DATE="$(parse_meta 'date')"
  APK_NAME="$(parse_meta 'apk_name')"
  APK_URL="$(parse_meta 'apk_url')"
  IPA_NAME="$(parse_meta 'ipa_name')"
  IPA_URL="$(parse_meta 'ipa_url')"
fi

if [ -z "${RESOLVED_TAG}" ]; then
  echo "[ERROR] 未能获取 Release 标签名" >&2
  exit 1
fi

VERSION="${RESOLVED_TAG#v}"
if [ -z "${RELEASE_DATE}" ]; then
  RELEASE_DATE="$(date -u +%Y-%m-%d)"
fi

calc_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    echo ""
  fi
}

calc_size() {
  if stat -c%s "$1" >/dev/null 2>&1; then
    stat -c%s "$1"
  else
    wc -c < "$1" | tr -d '[:space:]'
  fi
}

download_asset() {
  local name="$1"
  local raw_url="$2"
  if [ -z "${name}" ] || [ -z "${raw_url}" ]; then
    return 0
  fi
  local final_url="${raw_url}"
  if [ -n "${PROXY}" ]; then
    local trimmed_proxy="${PROXY%/}"
    final_url="${trimmed_proxy}/${raw_url}"
  fi
  local tmp_file="${TMP_DIR}/${name}"
  local dest_file="${DOWNLOADS_DIR}/${name}"
  echo "[INFO] 正在下载 ${name} ..."
  curl -fSL --retry 3 --connect-timeout 15 --max-time 300 -o "${tmp_file}" "${final_url}"
  if [ ! -s "${tmp_file}" ]; then
    echo "[ERROR] 下载文件为空：${name}" >&2
    exit 1
  fi
  mv -f "${tmp_file}" "${dest_file}"
  chmod 0644 "${dest_file}"
}

APK_SIZE=0
APK_SHA=""
if [ -n "${APK_NAME}" ] && [ -n "${APK_URL}" ]; then
  download_asset "${APK_NAME}" "${APK_URL}"
  APK_SIZE="$(calc_size "${DOWNLOADS_DIR}/${APK_NAME}")"
  APK_SHA="$(calc_sha256 "${DOWNLOADS_DIR}/${APK_NAME}")"
fi

IPA_SIZE=0
IPA_SHA=""
if [ -n "${IPA_NAME}" ] && [ -n "${IPA_URL}" ]; then
  download_asset "${IPA_NAME}" "${IPA_URL}"
  IPA_SIZE="$(calc_size "${DOWNLOADS_DIR}/${IPA_NAME}")"
  IPA_SHA="$(calc_sha256 "${DOWNLOADS_DIR}/${IPA_NAME}")"
fi

TMP_JSON="${DOWNLOADS_DIR}/.release.json.tmp"
cat > "${TMP_JSON}" <<EOF
{
  "version": "${VERSION}",
  "tag": "${RESOLVED_TAG}",
  "releaseDate": "${RELEASE_DATE}",
  "notes": "IPAFetch ${RESOLVED_TAG} 官方发布版本。",
  "android": {
    "filename": "${APK_NAME}",
    "size": ${APK_SIZE},
    "sha256": "${APK_SHA}",
    "url": "${APK_NAME:+/downloads/${APK_NAME}}",
    "fallbackUrl": "${APK_URL:-https://github.com/${REPO}/releases/latest}",
    "minOS": "Android 7.0 及以上"
  },
  "ios": {
    "filename": "${IPA_NAME}",
    "size": ${IPA_SIZE},
    "sha256": "${IPA_SHA}",
    "url": "${IPA_NAME:+/downloads/${IPA_NAME}}",
    "fallbackUrl": "${IPA_URL:-https://github.com/${REPO}/releases/latest}",
    "minOS": "iOS 15.0 / iPadOS 15.0 及以上"
  }
}
EOF

mv -f "${TMP_JSON}" "${DOWNLOADS_DIR}/release.json"
chmod 0644 "${DOWNLOADS_DIR}/release.json"

echo "[DONE] 已同步 ${RESOLVED_TAG} 到 ${DOWNLOADS_DIR}/release.json"
echo "  APK: ${APK_NAME:-无} (${APK_SIZE} bytes)"
echo "  IPA: ${IPA_NAME:-无} (${IPA_SIZE} bytes)"
