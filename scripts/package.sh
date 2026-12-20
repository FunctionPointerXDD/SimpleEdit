#!/usr/bin/env bash
# Windows 빌드 후 dist/에 폴더·zip·설치 파일 생성 (--no-zip은 폴더만)
# 설치 파일 버전은 VERSION 환경 변수, 없으면 가장 최근 git 태그
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
name="운전영상편집기"
out="$root/dist/$name"
wails="$(command -v wails || echo "$HOME/go/bin/wails")"

if [ ! -f "$root/tools/windows/yt-dlp.exe" ]; then
  "$root/scripts/fetch-tools.sh" windows
fi
if [ ! -f "$root/tools/windows/onnxruntime.dll" ] || [ ! -f "$root/tools/models/face_yunet_2026may.onnx" ] \
  || [ ! -f "$root/tools/models/object_tracking_vittrack_2023sep.onnx" ]; then
  "$root/scripts/fetch-tools.sh" ml
fi
if [ ! -f "$root/tools/windows/vcruntime140_1.dll" ]; then
  "$root/scripts/fetch-tools.sh" vcrt
fi
# 번호판 모델은 직접 학습한 것이라 받아 올 곳이 없다(scripts/plate로 학습 후 넣음)
if [ ! -f "$root/tools/models/plate_yolox_tiny.onnx" ]; then
  echo "tools/models/plate_yolox_tiny.onnx가 없습니다 (scripts/plate로 학습한 ONNX를 넣어 주세요)" >&2
  exit 1
fi
if [ ! -x "$root/tools/nsis/usr/bin/makensis" ]; then
  "$root/scripts/fetch-tools.sh" nsis
fi
version="${VERSION:-$(git -C "$root" describe --tags --abbrev=0 2>/dev/null || echo 0.0.0)}"
version="${version#v}"
command -v x86_64-w64-mingw32-gcc >/dev/null || {
  echo "mingw-w64가 필요합니다: sudo apt install gcc-mingw-w64-x86-64" >&2
  exit 1
}

cd "$root"
# onnxruntime_go가 cgo라 mingw로 크로스 빌드
CGO_ENABLED=1 CC=x86_64-w64-mingw32-gcc CXX=x86_64-w64-mingw32-g++ \
  "$wails" build -platform windows/amd64 -clean -trimpath -ldflags "-s -w"
# wails가 바인딩 파일 권한을 755로 바꿔 저장소 기준(644)으로 되돌린다
find frontend/wailsjs -type f -exec chmod 644 {} +

rm -rf "$out"
mkdir -p "$out/bin/models"
cp "build/bin/simpleEdit.exe" "$out/$name.exe"
cp tools/windows/yt-dlp.exe tools/windows/ffmpeg.exe tools/windows/ffprobe.exe tools/windows/deno.exe \
  tools/windows/onnxruntime.dll tools/windows/msvcp140.dll tools/windows/msvcp140_1.dll \
  tools/windows/vcruntime140.dll tools/windows/vcruntime140_1.dll "$out/bin/"
cp tools/models/face_yunet_2026may.onnx tools/models/plate_yolox_tiny.onnx \
  tools/models/object_tracking_vittrack_2023sep.onnx "$out/bin/models/"
# 모델·학습 데이터 출처(CC BY 4.0 표시 의무)
cp docs/model_notice.txt "$out/bin/models/출처.txt"
# 앱 라이선스(MIT)와 함께 넣은 도구·모델·Go 모듈의 라이선스 전문
cp LICENSE "$out/LICENSE.txt"
scripts/notices.sh > "$out/THIRD_PARTY_NOTICES.txt"

if [ "${1:-}" != "--no-zip" ]; then
  rm -f "$root/dist/$name.zip"
  # zip 명령은 한글 이름에 UTF-8 표시가 없어 Windows에서 깨짐
  (cd "$root/dist" && python3 -m zipfile -c "$name.zip" "$name")
  ls -lh "$root/dist/$name.zip"
  setup="$root/dist/$name-설치.exe"
  NSISDIR="$root/tools/nsis/usr/share/nsis" "$root/tools/nsis/usr/bin/makensis" -V2 \
    -DVERSION="$version" -DSRC="$out" -DOUT="$setup" -DICON="$root/build/windows/icon.ico" \
    "$root/scripts/installer.nsi"
  ls -lh "$setup"
fi
echo "완료: $out"
