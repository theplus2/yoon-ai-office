#!/bin/bash
# 더블클릭하면 터미널이 열리며 사무실이 시작되고 브라우저가 열립니다.
SELF="$0"; [ -L "$SELF" ] && SELF="$(readlink "$SELF")"
cd "$(dirname "$SELF")/.." || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "[!] Node.js 20 이상이 필요합니다. https://nodejs.org 에서 LTS 를 설치한 뒤 다시 실행하세요."
  read -r -p "엔터를 누르면 닫힙니다"; exit 1
fi
echo "윤's AI Office 를 시작합니다... (이 창을 닫으면 종료됩니다)"
( sleep 2; open "http://localhost:4317" 2>/dev/null || xdg-open "http://localhost:4317" 2>/dev/null ) &
node server/server.js
echo; echo "서버가 종료되었습니다. '포트 사용 중' 메시지였다면 이미 실행 중이니 http://localhost:4317 을 여세요."
read -r -p "엔터를 누르면 닫힙니다"
