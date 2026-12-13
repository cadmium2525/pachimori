#!/bin/sh
# lib/three.min.js を作り直す（js/scene3d.js が three から読み込む名前だけを入れた、小さい three.js）
#   sh tools/build-three.sh
# 必要なもの：Node.js（npm）。作業用フォルダに three と esbuild を入れて組み立てる。
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
VER=0.187.0
WORK=$(mktemp -d)
cd "$WORK"
npm init -y >/dev/null
npm i --silent esbuild three@$VER
NAMES=$(node -e '
  const s = require("fs").readFileSync(process.argv[1], "utf8");
  const m = s.match(/import\s*\{([^}]*)\}\s*from\s*["\x27]three["\x27]/);
  console.log(m[1].split(",").map((x) => x.trim()).filter((x) => x && x !== "RoomEnvironment").join(", "));
' "$ROOT/js/scene3d.js")
cat > entry.js <<EOT
export { $NAMES } from 'three';
export { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
EOT
npx esbuild entry.js --bundle --format=esm --minify --legal-comments=eof --outfile="$ROOT/lib/three.min.js"
cp node_modules/three/LICENSE "$ROOT/lib/LICENSE.three"
rm -rf "$WORK"
echo "lib/three.min.js を書き出しました（three $VER）"
