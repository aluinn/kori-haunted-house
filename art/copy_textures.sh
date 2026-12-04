#!/bin/sh
# Re-compresses the downloaded surface textures into public/textures (1024px, smaller files).
cd "$(dirname "$0")/.." || exit 1
mkdir -p public/textures
for f in art-source/polyhaven/tex/*.jpg; do
  sips -s format jpeg -s formatOptions 70 "$f" --out "public/textures/$(basename "$f")" >/dev/null || exit 1
done
