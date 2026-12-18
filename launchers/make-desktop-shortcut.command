#!/bin/bash
HERE="$(cd "$(dirname "$0")" && pwd)"
ln -sf "$HERE/start-office.command" "$HOME/Desktop/Yoon AI Office.command"
echo "바탕화면에 'Yoon AI Office.command' 를 만들었습니다. 더블클릭으로 실행하세요."
read -r -p "엔터를 누르면 닫힙니다"
