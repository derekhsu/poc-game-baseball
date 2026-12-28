#!/bin/bash
# 下載線上版的揮棒紀錄。金鑰只在記憶體中傳給 curl，不會出現在畫面、指令紀錄或行程清單。
#   download.sh <repo 以外的資料夾>
set -euo pipefail

CONFIG="${BASEBALL_CONFIG:-$HOME/.config/baseball-1v1/online.env}"

usage() {
  cat >&2 <<TEXT
$1

用法：download.sh <repo 以外的資料夾>
本機設定檔 $CONFIG 的內容：
  SITE_URL=https://線上版網址
  EXPORT_KEY_SERVICE=macOS 鑰匙圈中存放匯出金鑰的服務名稱
  EXCLUDE_MATCHES=測試用的比賽編號開頭，以逗號分隔（選填）
不用鑰匙圈時，改設環境變數 EXPORT_KEY。
TEXT
  exit 2
}

# 只取需要的設定，不執行設定檔的內容
setting() { sed -n "s/^$1=//p" "$CONFIG" | tail -n 1; }

[ $# -eq 1 ] || usage "要指定存放的資料夾"
[ -f "$CONFIG" ] || usage "找不到本機設定檔"
SITE_URL="$(setting SITE_URL)"
SERVICE="$(setting EXPORT_KEY_SERVICE)"
[ -n "$SITE_URL" ] || usage "設定檔缺少 SITE_URL"

mkdir -p "$1"
OUT="$(cd "$1" && pwd -P)"
if git -C "$OUT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then usage "紀錄不可放進 repo：$OUT"; fi

if [ -z "${EXPORT_KEY:-}" ]; then
  [ -n "$SERVICE" ] || usage "設定檔缺少 EXPORT_KEY_SERVICE"
  EXPORT_KEY="$(security find-generic-password -s "$SERVICE" -w)" || usage "鑰匙圈裡沒有 $SERVICE"
fi

FILE="$OUT/swings-$(date +%Y%m%d-%H%M%S).jsonl"
printf 'header = "Authorization: Bearer %s"\n' "$EXPORT_KEY" |
  curl --fail --silent --show-error --max-time 60 -K - -o "$FILE" "${SITE_URL%/}/swings" ||
  { rm -f "$FILE"; echo "下載失敗" >&2; exit 1; }

echo "$FILE"
echo "$(wc -l < "$FILE" | tr -d ' ') 球；最後一球（UTC）：$(tail -n 1 "$FILE" | sed -n 's/.*"time":"\([^"]*\)".*/\1/p')"
echo "測試場次：$(setting EXCLUDE_MATCHES)"
