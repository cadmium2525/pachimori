# パチ盛り！ — ドル箱山盛りチャレンジ（3D）

大当たりの出玉を、ドル箱にどこまで山盛りにできるかを競うブラウザゲームです。
スマホ・PC の両方で遊べます。サーバーもビルドも不要で、GitHub Pages にそのまま置けば動きます（開発・運用コスト 0 円）。

## あそびかた

- 画面を**押している間**、台の下皿から玉が出ます（長く押すほど勢いが増します）。
- **押したままスライド**すると、ドル箱が前後左右に動きます。黄色い輪が玉の落ちる場所です。
- 制限時間は 60 秒。箱からこぼれた玉が 40 個に達すると、その時点で終了です。
- 終了後、玉が落ち着いてから箱に残った玉の数が得点です。山の高さ・こぼれ数・称号も表示されます。
- 右上の地図は箱を真上から見た山の高さです（青〜緑：ふちより下、黄〜赤：ふちより上）。
- PC：矢印キー / WASD で箱を動かし、スペース / Enter で玉を出せます。

称号の目安：真ん中に注ぎっぱなしでおよそ 520 玉、うまく盛ると 550 玉前後です。
基準は `js/config.js` の `RANKS` で変えられます。

## GitHub Pages で公開する

1. このリポジトリを GitHub に push する（作業ブランチ `claude/nice-albattani-2vudec` を `main` にマージするのがおすすめ）。
2. GitHub のリポジトリで **Settings → Pages** を開く。
3. **Build and deployment** の Source を「Deploy from a branch」にし、ブランチ（`main`）とフォルダ（`/ (root)`）を選んで Save。
4. 数分後に `https://<ユーザー名>.github.io/pachimori/` で遊べます。

`.nojekyll` を置いてあるので、ファイルはそのまま配信されます。
ホーム画面に追加すると、アプリのように全画面で起動し、オフラインでも遊べます（PWA）。

## 手元で動かす

ES モジュールを使っているので、`index.html` を直接開くのではなく、簡単なサーバーを立ててください。

```sh
python3 -m http.server 8000
# → http://localhost:8000/
```

`?debug` を付けて開くと、開発用に `window.__pachi` からゲームの状態を見られます。

## ファイル構成

| パス | 内容 |
| --- | --- |
| `index.html`, `css/style.css` | 画面と HUD・メニュー |
| `js/main.js` | ゲームの進行・操作・得点 |
| `js/physics3d.js` | 玉の 3D 物理（自作。位置ベースの球の衝突・摩擦・眠り） |
| `js/scene3d.js` | three.js による 3D 描画（ホール・台・ドル箱・玉） |
| `js/audio.js` | BGM・効果音の再生（Web Audio、BGM はつなぎ目なしでループ） |
| `js/config.js` | 箱の大きさ・制限時間・こぼれ上限・称号 |
| `lib/three.min.js` | three.js（使う部品だけを入れた縮小版、MIT ライセンス） |
| `assets/audio/` | BGM・効果音（mp3） |
| `audio-src/` | 音の元データ（かなでるの JSON）と書き出しスクリプト |
| `tools/build-three.sh` | `lib/three.min.js` を作り直すスクリプト |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA（オフライン・ホーム画面追加） |

## BGM・効果音の作り直し

音はすべて [mp4mp3](https://github.com/cadmium2525/mp4mp3) の「かなでる」（`daw/`）のエンジンで、`audio-src/` の JSON から作っています。
Node.js と ffmpeg が必要です。

```sh
git clone https://github.com/cadmium2525/mp4mp3 ../mp4mp3
node audio-src/build.mjs                 # 全部作り直す
node audio-src/build.mjs chin bgm_game     # JSON のファイル名（拡張子なし）で一部だけ
node audio-src/build.mjs --daw /path/to/mp4mp3/daw
```

- `audio-src/bgm/*.json`：曲。最後の余韻を頭に重ね、ループの頭 0.5 秒を後ろに足して書き出します。
  曲の長さを変えたときは `js/audio.js` の `LOOP`（ループ 1 周の秒数）も合わせて直してください。
- `audio-src/se/*.json`：効果音。`assets/audio/se_<名前>.mp3` になります。
- JSON は かなでる の画面で開いて編集することもできます。

## three.js の作り直し

`js/scene3d.js` で three から読み込む名前を増やしたときは、縮小版を作り直してください（Node.js が必要）。

```sh
sh tools/build-three.sh
```

## ライセンス

- three.js：MIT License（`lib/LICENSE.three`）
- BGM・効果音：かなでる（mp4mp3）で作成
