#!/usr/bin/env bash
# Generates the desktop and mobile WebP frame sequences consumed by script.js.
#
# Frame rate choice: 30fps.
#   This is scroll-driven, not real-time playback, so the ceiling that
#   matters is "how many unique frames can a scroll gesture resolve per
#   second" — not display refresh rate. Fast flings rarely traverse more
#   than ~20-25 unique on-screen frames/sec even on a 120Hz trackpad, so
#   30fps already exceeds what's perceptible while keeping the frame
#   count (and therefore total download) half of what 60fps would need.
#   Drop to 24fps (--fps 24 below) if you want a lighter payload and can't
#   tell the difference on your footage; the code needs no changes either
#   way, just update CONFIG.frameCount in script.js to match.
#
# Format choice: WebP.
#   AVIF is smaller but decodes slower per-frame in most browsers today,
#   which matters here because decode speed (not just file size) is what
#   keeps scrubbing responsive. WebP is the practical middle ground:
#   ~25-35% smaller than JPEG at equivalent quality, universally supported,
#   and fast to decode. If your target browsers are all AVIF-capable and
#   you've benchmarked decode time on your own footage, swap -c:v libwebp
#   for -c:v libaom-av1 and adjust the file extension/path in CONFIG.

set -euo pipefail

SRC="${1:-itachi-source.mov}"
DURATION="${2:-4}"
FPS="${3:-30}"

mkdir -p frames/desktop frames/mobile

echo "Extracting ${FPS}fps desktop frames (1600w)..."
ffmpeg -y -i "$SRC" -t "$DURATION" \
  -vf "fps=${FPS},scale=1600:-2:flags=lanczos" \
  -c:v libwebp -q:v 82 -compression_level 4 -preset picture \
  frames/desktop/frame_%04d.webp

echo "Extracting ${FPS}fps mobile frames (800w)..."
ffmpeg -y -i "$SRC" -t "$DURATION" \
  -vf "fps=${FPS},scale=800:-2:flags=lanczos" \
  -c:v libwebp -q:v 78 -compression_level 4 -preset picture \
  frames/mobile/frame_%04d.webp

COUNT=$(ls frames/desktop | wc -l | tr -d ' ')
echo "Done: $COUNT frames per resolution."
echo "If this doesn't equal ${DURATION} x ${FPS}, update CONFIG.frameCount in script.js to $COUNT."

du -sh frames/desktop frames/mobile