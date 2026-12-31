#!/usr/bin/env bash
set -euo pipefail

# 用法：
#   ./scripts/sync-release.sh                # 拉取 GitHub latest Release（幂等，已同步则跳过）
#   ./scripts/sync-release.sh --force        # 强制重新下载并校验 latest Release
#   ./scripts/sync-release.sh v0.6.3         # 拉取指定标签 Release
#   ./scripts/sync-release.sh v0.6.3 --force # 强制拉取并校验指定标签 Release
# 可选环境变量：
#   GITHUB_REPO=Therenery/IPAFetch
#   GITHUB_PROXY=https://你的加速前缀/       # 默认空，不硬编码任何代理
#   GITHUB_TOKEN=ghp_xxx                     # 可选，避免 API 限流
#   LOCK_FILE=/tmp/ipafetch-sync-release.lock

REPO="${GITHUB_REPO:-Therenery/IPAFetch}"
PROXY="${GITHUB_PROXY:-}"
LOCK_FILE="${LOCK_FILE:-/tmp/ipafetch-sync-release.lock}"
TAG="latest"
FORCE=0

for arg in "$@"; do
  case "${arg}" in
    --force|-f)
      FORCE=1
      ;;
    --help|-h)
      sed -n '4,13p' "${BASH_SOURCE[0]}"
      exit 0
      ;;
    *)
      TAG="${arg}"
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LANDING_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DOWNLOADS_DIR="${LANDING_DIR}/downloads"
RELEASE_JSON="${DOWNLOADS_DIR}/release.json"

mkdir -p "${DOWNLOADS_DIR}"

# 并发锁保护：避免定时任务重叠运行
if command -v flock >/dev/null 2>&1; then
  exec 9>"${LOCK_FILE}"
  if ! flock -n 9; then
    echo "[SKIP] 已有另一个同步任务正在执行（锁文件：${LOCK_FILE}）"
    exit 0
  fi
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

if [ "${TAG}" = "latest" ]; then
  API_URL="https://api.github.com/repos/${REPO}/releases/latest"
else
  API_URL="https://api.github.com/repos/${REPO}/releases/tags/${TAG}"
fi

echo "[INFO] 正在查询 ${REPO} (${TAG}) ..."

CURL_ARGS=(-fsSL --retry 3 --retry-delay 2 --connect-timeout 15 --max-time 60 -H "Accept: application/vnd.github+json" -H "User-Agent: IPAFetch-LandingSync/2.0")
if [ -n "${GITHUB_TOKEN:-}" ]; then
  CURL_ARGS+=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
fi

RELEASE_META_FILE="${TMP_DIR}/release_api.json"
curl "${CURL_ARGS[@]}" "${API_URL}" > "${RELEASE_META_FILE}"

# 必须依赖 python3 或 jq 做结构化解析
calc_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print tolower($1)}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print tolower($1)}'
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

check_zip_magic() {
  local file_path="$1"
  if command -v python3 >/dev/null 2>&1; then
    python3 - "${file_path}" <<'PY'
import sys
with open(sys.argv[1], 'rb') as f:
    head = f.read(4)
sys.exit(0 if head == b'PK\x03\x04' else 1)
PY
  elif command -v od >/dev/null 2>&1; then
    local magic
    magic="$(od -An -tx1 -N4 "${file_path}" | tr -d '[:space:]')"
    [ "${magic}" = "504b0304" ]
  else
    echo "[ERROR] 缺少 python3 与 od，无法校验安装包 ZIP 魔数" >&2
    return 1
  fi
}

parse_release_fields() {
  if command -v python3 >/dev/null 2>&1; then
    python3 - "${RELEASE_META_FILE}" <<'PY'
import json, shlex, sys

data = json.load(open(sys.argv[1], encoding='utf-8'))
assets = data.get('assets') or []

def pick_ext(ext):
    for a in assets:
        name = str(a.get('name') or '')
        if name.lower().endswith(ext):
            return (
                name,
                str(a.get('browser_download_url') or ''),
                int(a.get('size') or 0),
            )
    return ('', '', 0)

def pick_checksum():
    candidates = ('sha256sums', 'sha256sums.txt', 'checksums.txt', 'checksums.sha256')
    for a in assets:
        name = str(a.get('name') or '')
        if name.lower() in candidates:
            return (name, str(a.get('browser_download_url') or ''))
    return ('', '')

apk_name, apk_url, apk_exp_size = pick_ext('.apk')
ipa_name, ipa_url, ipa_exp_size = pick_ext('.ipa')
sum_name, sum_url = pick_checksum()

values = {
    'RESOLVED_TAG': str(data.get('tag_name') or ''),
    'RELEASE_DATE': str(data.get('published_at') or '')[:10],
    'APK_NAME': apk_name,
    'APK_URL': apk_url,
    'APK_EXPECTED_SIZE': str(apk_exp_size),
    'IPA_NAME': ipa_name,
    'IPA_URL': ipa_url,
    'IPA_EXPECTED_SIZE': str(ipa_exp_size),
    'SUM_NAME': sum_name,
    'SUM_URL': sum_url,
}
for k, v in values.items():
    print(f'{k}={shlex.quote(v)}')
PY
  elif command -v jq >/dev/null 2>&1; then
    jq -r '
      def pick_ext($ext): ([.assets[]? | select((.name // "") | ascii_downcase | endswith($ext))][0] // null);
      def pick_sum: ([.assets[]? | select(((.name // "") | ascii_downcase) as $n | ($n == "sha256sums" or $n == "sha256sums.txt" or $n == "checksums.txt" or $n == "checksums.sha256"))][0] // null);
      (pick_ext(".apk")) as $apk |
      (pick_ext(".ipa")) as $ipa |
      (pick_sum) as $sum |
      "RESOLVED_TAG=" + ((.tag_name // "") | @sh),
      "RELEASE_DATE=" + (((.published_at // "")[0:10]) | @sh),
      "APK_NAME=" + (($apk.name // "") | @sh),
      "APK_URL=" + (($apk.browser_download_url // "") | @sh),
      "APK_EXPECTED_SIZE=" + ((($apk.size // 0) | tostring) | @sh),
      "IPA_NAME=" + (($ipa.name // "") | @sh),
      "IPA_URL=" + (($ipa.browser_download_url // "") | @sh),
      "IPA_EXPECTED_SIZE=" + ((($ipa.size // 0) | tostring) | @sh),
      "SUM_NAME=" + (($sum.name // "") | @sh),
      "SUM_URL=" + (($sum.browser_download_url // "") | @sh)
    ' "${RELEASE_META_FILE}"
  else
    echo "[ERROR] 需要安装 python3 或 jq 以解析 Release 元数据" >&2
    exit 1
  fi
}

eval "$(parse_release_fields)"

if [ -z "${RESOLVED_TAG}" ]; then
  echo "[ERROR] 未能获取 Release 标签名" >&2
  exit 1
fi

VERSION="${RESOLVED_TAG#v}"
if [ -z "${RELEASE_DATE}" ]; then
  RELEASE_DATE="$(date -u +%Y-%m-%d)"
fi

# 校验本地是否已完整同步该版本（幂等跳过）
check_already_synced() {
  [ "${FORCE}" -eq 0 ] || return 1
  [ "${TAG}" = "latest" ] || return 1
  [ -f "${RELEASE_JSON}" ] || return 1

  local local_meta
  if command -v python3 >/dev/null 2>&1; then
    local_meta="$(python3 - "${RELEASE_JSON}" "${RESOLVED_TAG}" "${APK_NAME}" "${APK_EXPECTED_SIZE}" "${IPA_NAME}" "${IPA_EXPECTED_SIZE}" "${DOWNLOADS_DIR}" <<'PY'
import hashlib, json, os, sys

rel_path, target_tag, apk_name, apk_exp_s, ipa_name, ipa_exp_s, dl_dir = sys.argv[1:8]
try:
    rel = json.load(open(rel_path, encoding='utf-8'))
except Exception:
    print("NO")
    sys.exit(0)

if str(rel.get('tag') or '') != target_tag:
    print("NO")
    sys.exit(0)

def sha256_file(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for chunk in iter(lambda: f.read(65536), b''):
            h.update(chunk)
    return h.hexdigest().lower()

def verify_pkg(key, exp_name, exp_size_str):
    pkg = rel.get(key) or {}
    if not exp_name:
        return True
    if str(pkg.get('filename') or '') != exp_name:
        return False
    recorded_sha = str(pkg.get('sha256') or '').strip().lower()
    if not recorded_sha:
        return False
    fpath = os.path.join(dl_dir, exp_name)
    if not os.path.isfile(fpath):
        return False
    actual_size = os.path.getsize(fpath)
    if actual_size < 1024:
        return False
    exp_size = int(exp_size_str or 0)
    if exp_size > 0 and actual_size != exp_size:
        return False
    with open(fpath, 'rb') as f:
        if f.read(4) != b'PK\x03\x04':
            return False
    return sha256_file(fpath) == recorded_sha

if verify_pkg('android', apk_name, apk_exp_s) and verify_pkg('ios', ipa_name, ipa_exp_s):
    print("YES")
else:
    print("NO")
PY
)"
    [ "${local_meta}" = "YES" ]
  elif command -v jq >/dev/null 2>&1; then
    local local_tag
    local_tag="$(jq -r '.tag // ""' "${RELEASE_JSON}" 2>/dev/null || echo "")"
    [ "${local_tag}" = "${RESOLVED_TAG}" ] || return 1
    if [ -n "${APK_NAME}" ]; then
      local apk_path="${DOWNLOADS_DIR}/${APK_NAME}"
      local apk_rec_sha
      apk_rec_sha="$(jq -r '.android.sha256 // ""' "${RELEASE_JSON}" 2>/dev/null | tr '[:upper:]' '[:lower:]')"
      [ -s "${apk_path}" ] && [ -n "${apk_rec_sha}" ] && [ "$(calc_sha256 "${apk_path}")" = "${apk_rec_sha}" ] || return 1
    fi
    if [ -n "${IPA_NAME}" ]; then
      local ipa_path="${DOWNLOADS_DIR}/${IPA_NAME}"
      local ipa_rec_sha
      ipa_rec_sha="$(jq -r '.ios.sha256 // ""' "${RELEASE_JSON}" 2>/dev/null | tr '[:upper:]' '[:lower:]')"
      [ -s "${ipa_path}" ] && [ -n "${ipa_rec_sha}" ] && [ "$(calc_sha256 "${ipa_path}")" = "${ipa_rec_sha}" ] || return 1
    fi
    return 0
  else
    return 1
  fi
}

if check_already_synced; then
  echo "[SKIP] 已同步最新版本 ${RESOLVED_TAG}，无需重复下载"
  exit 0
fi

# 下载可选校验文件（SHA256SUMS / checksums.txt 等）
SUM_FILE=""
if [ -n "${SUM_NAME}" ] && [ -n "${SUM_URL}" ]; then
  SUM_FINAL_URL="${SUM_URL}"
  if [ -n "${PROXY}" ]; then
    SUM_FINAL_URL="${PROXY%/}/${SUM_URL}"
  fi
  echo "[INFO] 发现校验文件 ${SUM_NAME}，正在拉取 ..."
  if curl -fSL --retry 2 --connect-timeout 15 --max-time 60 -o "${TMP_DIR}/${SUM_NAME}" "${SUM_FINAL_URL}"; then
    SUM_FILE="${TMP_DIR}/${SUM_NAME}"
  else
    echo "[WARN] 校验文件 ${SUM_NAME} 下载失败，将继续执行大小与 ZIP 魔数校验" >&2
  fi
fi

lookup_expected_sha256() {
  local asset_name="$1"
  [ -n "${SUM_FILE}" ] && [ -f "${SUM_FILE}" ] || return 0
  awk -v target="${asset_name}" '
    {
      fname = $2
      sub(/^\*/, "", fname)
      sub(/^.*\//, "", fname)
      if (fname == target && $1 ~ /^[0-9a-fA-F]{64}$/) {
        print tolower($1)
        exit
      }
    }
  ' "${SUM_FILE}"
}

download_and_verify_asset() {
  local name="$1"
  local raw_url="$2"
  local expected_size="$3"
  if [ -z "${name}" ] || [ -z "${raw_url}" ]; then
    return 0
  fi

  local final_url="${raw_url}"
  if [ -n "${PROXY}" ]; then
    final_url="${PROXY%/}/${raw_url}"
  fi

  local tmp_file="${TMP_DIR}/${name}"
  echo "[INFO] 正在下载 ${name} ..."
  curl -fSL --retry 3 --retry-delay 2 --connect-timeout 15 --max-time 300 -o "${tmp_file}" "${final_url}"

  if [ ! -s "${tmp_file}" ]; then
    echo "[ERROR] 下载文件为空：${name}" >&2
    exit 1
  fi

  local actual_size
  actual_size="$(calc_size "${tmp_file}")"
  if [ "${actual_size}" -lt 1024 ]; then
    echo "[ERROR] 文件过小（${actual_size} bytes < 1024），疑似错误响应：${name}" >&2
    exit 1
  fi

  if [ "${expected_size}" -gt 0 ] && [ "${actual_size}" -ne "${expected_size}" ]; then
    echo "[ERROR] 文件大小校验失败：${name}（实际 ${actual_size} bytes，期望 ${expected_size} bytes）" >&2
    exit 1
  fi

  local lower_name
  lower_name="$(printf '%s' "${name}" | tr '[:upper:]' '[:lower:]')"
  case "${lower_name}" in
    *.apk|*.ipa|*.tipa)
      if ! check_zip_magic "${tmp_file}"; then
        echo "[ERROR] 安装包魔数校验失败（非有效 ZIP/APK/IPA 文件头 PK\\x03\\x04）：${name}" >&2
        exit 1
      fi
      ;;
  esac

  local actual_sha expected_sha
  actual_sha="$(calc_sha256 "${tmp_file}")"
  expected_sha="$(lookup_expected_sha256 "${name}")"
  if [ -n "${expected_sha}" ] && [ "${actual_sha}" != "${expected_sha}" ]; then
    echo "[ERROR] SHA-256 校验不匹配：${name}（实际 ${actual_sha}，期望 ${expected_sha}）" >&2
    exit 1
  fi

  echo "[OK] 校验通过：${name} (${actual_size} bytes, sha256=${actual_sha})"
}

# 阶段一：全部先下载到独立 TMP_DIR 并通过校验，绝不提前覆盖 DOWNLOADS_DIR
if [ -n "${APK_NAME}" ] && [ -n "${APK_URL}" ]; then
  download_and_verify_asset "${APK_NAME}" "${APK_URL}" "${APK_EXPECTED_SIZE}"
fi

if [ -n "${IPA_NAME}" ] && [ -n "${IPA_URL}" ]; then
  download_and_verify_asset "${IPA_NAME}" "${IPA_URL}" "${IPA_EXPECTED_SIZE}"
fi

# 阶段二：原子移入 DOWNLOADS_DIR
APK_SIZE=0
APK_SHA=""
if [ -n "${APK_NAME}" ] && [ -f "${TMP_DIR}/${APK_NAME}" ]; then
  APK_SIZE="$(calc_size "${TMP_DIR}/${APK_NAME}")"
  APK_SHA="$(calc_sha256 "${TMP_DIR}/${APK_NAME}")"
  mv -f "${TMP_DIR}/${APK_NAME}" "${DOWNLOADS_DIR}/${APK_NAME}"
  chmod 0644 "${DOWNLOADS_DIR}/${APK_NAME}"
fi

IPA_SIZE=0
IPA_SHA=""
if [ -n "${IPA_NAME}" ] && [ -f "${TMP_DIR}/${IPA_NAME}" ]; then
  IPA_SIZE="$(calc_size "${TMP_DIR}/${IPA_NAME}")"
  IPA_SHA="$(calc_sha256 "${TMP_DIR}/${IPA_NAME}")"
  mv -f "${TMP_DIR}/${IPA_NAME}" "${DOWNLOADS_DIR}/${IPA_NAME}"
  chmod 0644 "${DOWNLOADS_DIR}/${IPA_NAME}"
fi

# 阶段三：安全生成并原子替换 release.json（保留同 tag 的人工润色说明及 minOS/minOSEn）
TMP_JSON="${DOWNLOADS_DIR}/.release.json.tmp"
if command -v python3 >/dev/null 2>&1; then
  python3 - "${RELEASE_META_FILE}" "${RELEASE_JSON}" "${TMP_JSON}" "${REPO}" "${VERSION}" "${RESOLVED_TAG}" "${RELEASE_DATE}" "${APK_NAME}" "${APK_URL}" "${APK_SIZE}" "${APK_SHA}" "${IPA_NAME}" "${IPA_URL}" "${IPA_SIZE}" "${IPA_SHA}" <<'PY'
import json, os, re, sys

(
    meta_path, existing_path, out_path, repo, version, tag, rel_date,
    apk_name, apk_url, apk_size_s, apk_sha,
    ipa_name, ipa_url, ipa_size_s, ipa_sha,
) = sys.argv[1:16]

meta = json.load(open(meta_path, encoding='utf-8'))
existing = {}
if os.path.isfile(existing_path):
    try:
        existing = json.load(open(existing_path, encoding='utf-8'))
    except Exception:
        existing = {}

def clean_body_first_paragraph(body):
    if not body:
        return ''
    text = str(body).replace('\r\n', '\n').replace('\r', '\n')
    text = re.sub(r'<!--.*?-->', '', text, flags=re.DOTALL)
    lines = []
    for line in text.split('\n'):
        stripped = line.strip()
        if not stripped:
            if lines:
                break
            continue
        if stripped.startswith('#'):
            continue
        if stripped.startswith('|') or stripped.startswith('```'):
            if lines:
                break
            continue
        lines.append(stripped)
    merged = ' '.join(lines).strip()
    return merged[:240] if merged else ''

same_tag = str(existing.get('tag') or '') == tag
notes = ''
notes_en = ''
if same_tag:
    notes = str(existing.get('notes') or '').strip()
    notes_en = str(existing.get('notesEn') or existing.get('notes_en') or '').strip()

if not notes:
    notes = clean_body_first_paragraph(meta.get('body')) or f'IPAFetch {tag} 官方发布版本。'
if not notes_en:
    notes_en = f'IPAFetch {tag} official release.'

existing_android = existing.get('android') if isinstance(existing.get('android'), dict) else {}
existing_ios = existing.get('ios') if isinstance(existing.get('ios'), dict) else {}

payload = {
    'version': version,
    'tag': tag,
    'releaseDate': rel_date,
    'notes': notes,
    'notesEn': notes_en,
    'android': {
        'filename': apk_name,
        'size': int(apk_size_s or 0),
        'sha256': apk_sha,
        'url': f'/downloads/{apk_name}' if apk_name else '',
        'fallbackUrl': apk_url or f'https://github.com/{repo}/releases/latest',
        'minOS': str(existing_android.get('minOS') or 'Android 7.0 及以上'),
        'minOSEn': str(existing_android.get('minOSEn') or existing_android.get('minOS_en') or 'Android 7.0+'),
    },
    'ios': {
        'filename': ipa_name,
        'size': int(ipa_size_s or 0),
        'sha256': ipa_sha,
        'url': f'/downloads/{ipa_name}' if ipa_name else '',
        'fallbackUrl': ipa_url or f'https://github.com/{repo}/releases/latest',
        'minOS': str(existing_ios.get('minOS') or 'iOS 15.0 / iPadOS 15.0 及以上'),
        'minOSEn': str(existing_ios.get('minOSEn') or existing_ios.get('minOS_en') or 'iOS 15.0 / iPadOS 15.0+'),
    },
}

with open(out_path, 'w', encoding='utf-8', newline='\n') as f:
    json.dump(payload, f, ensure_ascii=False, indent=2)
    f.write('\n')
PY
elif command -v jq >/dev/null 2>&1; then
  jq -n \
    --arg version "${VERSION}" \
    --arg tag "${RESOLVED_TAG}" \
    --arg releaseDate "${RELEASE_DATE}" \
    --arg notes "IPAFetch ${RESOLVED_TAG} 官方发布版本。" \
    --arg notesEn "IPAFetch ${RESOLVED_TAG} official release." \
    --arg apkName "${APK_NAME}" \
    --argjson apkSize "${APK_SIZE}" \
    --arg apkSha "${APK_SHA}" \
    --arg apkUrl "${APK_URL:-https://github.com/${REPO}/releases/latest}" \
    --arg ipaName "${IPA_NAME}" \
    --argjson ipaSize "${IPA_SIZE}" \
    --arg ipaSha "${IPA_SHA}" \
    --arg ipaUrl "${IPA_URL:-https://github.com/${REPO}/releases/latest}" \
    '{
      version: $version,
      tag: $tag,
      releaseDate: $releaseDate,
      notes: $notes,
      notesEn: $notesEn,
      android: {
        filename: $apkName,
        size: $apkSize,
        sha256: $apkSha,
        url: (if $apkName != "" then "/downloads/" + $apkName else "" end),
        fallbackUrl: $apkUrl,
        minOS: "Android 7.0 及以上",
        minOSEn: "Android 7.0+"
      },
      ios: {
        filename: $ipaName,
        size: $ipaSize,
        sha256: $ipaSha,
        url: (if $ipaName != "" then "/downloads/" + $ipaName else "" end),
        fallbackUrl: $ipaUrl,
        minOS: "iOS 15.0 / iPadOS 15.0 及以上",
        minOSEn: "iOS 15.0 / iPadOS 15.0+"
      }
    }' > "${TMP_JSON}"
else
  echo "[ERROR] 需要安装 python3 或 jq 以生成 release.json" >&2
  exit 1
fi

mv -f "${TMP_JSON}" "${RELEASE_JSON}"
chmod 0644 "${RELEASE_JSON}"

# 阶段四：原子更新成功后，清理不属于当前版本的历史 IPAFetch-*.apk / .ipa 文件
for old_file in "${DOWNLOADS_DIR}"/IPAFetch-*.apk "${DOWNLOADS_DIR}"/IPAFetch-*.ipa; do
  [ -f "${old_file}" ] || continue
  base_name="$(basename "${old_file}")"
  if [ "${base_name}" != "${APK_NAME}" ] && [ "${base_name}" != "${IPA_NAME}" ]; then
    echo "[CLEAN] 移除历史安装包：${base_name}"
    rm -f "${old_file}"
  fi
done

echo "[DONE] 已同步 ${RESOLVED_TAG} 到 ${RELEASE_JSON}"
echo "  APK: ${APK_NAME:-无} (${APK_SIZE} bytes)"
echo "  IPA: ${IPA_NAME:-无} (${IPA_SIZE} bytes)"
