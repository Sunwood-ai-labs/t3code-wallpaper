<p align="center">
  <img src="assets/header.svg" alt="T3 Code 壁紙パッチ — T3 Code の背景に画像か動画を敷き、サイドバーをすりガラスにする" width="1280">
</p>

<p align="center">
  <a href="https://github.com/Sunwood-ai-labs/t3code-wallpaper/actions/workflows/ci.yml"><img src="https://github.com/Sunwood-ai-labs/t3code-wallpaper/actions/workflows/ci.yml/badge.svg" alt="CI の状態"></a>
  <a href="https://github.com/Sunwood-ai-labs/t3code-wallpaper/blob/main/LICENSE"><img src="https://img.shields.io/github/license/Sunwood-ai-labs/t3code-wallpaper" alt="ライセンス: MIT"></a>
  <a href="https://nodejs.org/en/about/previous-releases"><img src="https://img.shields.io/badge/Node.js-22%2B-5FA04E?logo=nodedotjs&logoColor=white" alt="Node.js 22 以上"></a>
</p>

<p align="center">
  <a href="README.md"><img src="assets/language-en.svg" alt="English" width="92" height="32"></a>
  <a href="README.ja.md"><img src="assets/language-ja-active.svg" alt="日本語 — 選択中" width="86" height="32"></a>
</p>

<h1 align="center">T3 Code 壁紙パッチ</h1>

<p align="center"><strong>T3 Code の背景に好きな画像や動画を敷き、サイドバーはぼかして透かす。</strong></p>

<p align="center">
  <img src="docs/list-ja.png" width="460" alt="夜空を透かしたプロジェクト別の単行スレッド一覧">
</p>

一覧を開くと会話が隠れ、星空だけが透けて見えます。左上のボタンでもう一度開閉できます。

<p align="center">
  <img src="docs/threads-ja.gif" width="390" alt="夜空が動く間に一覧を閉じ、会話から再び一覧へ戻る4秒間">
</p>

PCでは横長の動画に切り替わり、月と本が会話の横に広がります。

<p align="center">
  <img src="docs/library-ja.png" width="1320" alt="PCで会話と一覧の背景に広がる月夜の図書館">
</p>

実際のWeb画面を隔離したChromiumで撮影しました。会話・案件・環境は架空です。スマホは実機ではなく390 × 844のブラウザ表示です。GIFとPC画像は入力欄の上までを掲載しています。

<details>
<summary>夜空の壁紙を再現する</summary>

隔離環境で pingdotgg/t3code の b04a1049af3a1d33ac37f7da6d01d90894575278 を Web ビルドし、このリポジトリの壁紙パッチを準備します。撮影は架空の会話とプロジェクトです。

1. パッチのルートで下記のコマンドを実行し、同梱の wallpaper.jpg から無音動画を生成します。元絵は © 2026 T3 Tools Inc.、MIT。再配布時は THIRD_PARTY_NOTICES.md の著作権表示と許諾文を添付してください。
2. 下記の JSON を同じ場所に demo.json として保存し、末尾のコマンドで隔離ビルドに適用します。引数には apps/web/dist を含むルートの絶対パスを指定します。mobileListHighContrast は任意の追加設定で既定値は false です。
3. Settings → General → Display → Language で日本語を選び、Iris ダークにします。全案件・全環境で Labs の Boring sidebar (group by project) をオン、Two-line folder rows をオフにします。390 × 844 CSS px、端末倍率2で会話の同期後に左上から一覧を開きます。一覧幅は378 CSS pxでした。動画を再生したまま約3秒の場面を確認してください。一時停止すると静止画に切り替わります。

```sh
ffmpeg -nostdin -n -i wallpaper.jpg -vf "scale=3344:1882,zoompan=z='1.06+0.055*cos(on*PI/48)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=96:s=1440x810:fps=24,format=yuv420p" -an -c:v libx264 -preset fast -crf 18 night.mp4
ffmpeg -nostdin -n -loop 1 -framerate 24 -i wallpaper.jpg -vf "crop=198:430:788+12*sin(t*PI/2):0,scale=540:1170,colorbalance=rs=0.06:bs=0.16:bm=0.13,eq=contrast=1.05:saturation=1.55:brightness=-0.10,lutrgb=r=val*0.49:g=val*0.45:b=val*0.62,format=yuv420p" -frames:v 96 -an -c:v libx264 -crf 17 night-sky-mobile.mp4
```

```json
{"image":"wallpaper.jpg","video":"night.mp4","mobileVideo":"night-sky-mobile.mp4","veil":66,"sidebar":true,"sidebarVeil":46,"sidebarBlur":18,"mobileList":true,"mobileListVeil":55,"mobileListBlur":4,"mobileListBackdrop":8,"mobileListHideBehind":true,"mobileListHighContrast":true,"patch":{"dirs":["apps/web/dist"]}}
```

```sh
node patch.mjs "<absolute isolated build root>" apply --config demo.json
node patch.mjs "<absolute isolated build root>" check --config demo.json
```

</details>

**使い方は2つ。** デスクトップアプリでは、小さなスクリプトが起動中のアプリに壁紙を差し込み、アプリのファイルには触りません。自分で配信している Web ビルドでは、目印を付けたブロック（またはスクリプトファイル1つ）を追加し、元に戻すときはバイト単位で取り除きます。スマホでは、スレッド一覧の背後の会話を隠して壁紙を見せることができます。

## 🚀 デスクトップアプリ

1. [Node.js](https://nodejs.org/en/about/previous-releases) 22 以上と、`%LOCALAPPDATA%\Programs\t3code` に入れた T3 Code (Nightly) を用意します。
2. このリポジトリを clone するかダウンロードして、使いたい画像を `wallpaper.jpg` として置くか、`config.json` の `image` に任意の JPG・PNG を指定します。
3. `launch.bat` へのショートカット（例: デスクトップの「T3 Code (壁紙付き)」）を作り、そこから起動します。通常のショートカットで起動すると壁紙は付きません。すでに T3 Code が通常モードで動いている場合は、いったん終了してください。

動画にするときは `config.json` で `video` を指定します。同梱の見本クリップなら、このまま動きます。

```json
"video": "samples/sample-video.mp4",
"mobileVideo": "samples/sample-video-mobile.mp4"
```

## 🌐 自分で配信している Web ビルド

`patch.mjs` は展開済みのビルド（チェックアウトの `dist` フォルダや、自分で持っているコピーなど）に対して動きます。必要なのは Node.js だけです。

```bash
node patch.mjs <アプリのルート> apply --config config.json --dry-run
node patch.mjs <アプリのルート> apply --config config.json
node patch.mjs <アプリのルート> check --config config.json
node patch.mjs <アプリのルート> restore --config config.json
```

`--dry-run` は変更されるファイルとフォルダをすべて表示し、何も書き込みません。

- **対象フォルダ。** 既定は `apps/web/public`、`apps/web/dist`、`apps/server/dist/client` です（`patch.dirs`）。
- **壁紙スクリプトがあるとき。** フォルダに `m3-wallpaper.js` があれば、その末尾に目印付きのブロックを1つ追記し、クリップを壁紙の隣に置きます。ファイルのほかの部分はそのままです。
- **ないとき。** そのスクリプトがないフォルダでは、`t3code-wallpaper.js` を追加し、`index.html` の `</head>` の前に目印付きの行を1つ入れます。静止画像・ベール・すりガラスのサイドバー・クリップ・スマホの一覧は、このスクリプトが自分で描きます。
- **触らないもの。** `m3-wallpaper.css`、`m3-wallpaper-config.json`、そして上記以外のすべてのファイルです。`index.html` で増えるのは目印付きの1行だけなので、ほかのパッチが入れた要素はそのまま残ります。
- **再適用。** 同じ設定でもう一度 `apply` を実行しても、何も書き込みません。設定を変えた場合はブロックとクリップを置き換え、以前追加したうち使わなくなったクリップを除去します。
- **復元。** パッチが追加したものだけを取り除きます。間に誰かが書き換えたクリップやスクリプトは残して知らせます。ページやスクリプトの別の箇所が編集されていても、取り除くのは目印付きの行やブロックだけです。

**対象の外は変えません。** 最初の書き込みの前に、作成・書き換え・削除するすべてのパスを調べます。アプリのルート、その上のフォルダから対象までの各フォルダ、一時ファイルやクリップも含みます。どこか1つでもリンク（ジャンクション、シンボリックリンク、その他の再解析ポイント）、ハードリンクが複数あるファイル、ルートの外、調べられないパスだと、実行全体が止まり何も書き込みません。Windows ではファイル属性を PowerShell で読み、照会に失敗したときも止まります。1つのフォルダが拒否されたり想定外の状態だったりすると、ほかのフォルダにも書き込みません。

別の動画壁紙パッチ（例: `m3-wallpaper-video.css`）が残ったフォルダには適用しません。先にそのパッチ専用のツールで復元してください。

**Windows のパス長にご注意ください。** アプリは浅い階層に置き、適用前に上の `--dry-run` で確認してください。新しく作るファイルやフォルダの絶対パスが、末尾に `.t3wp-tmp` を付けた一時ファイルも含めて1つでも260文字以上（UTF-16 コード単位）になると、すべての対象への書き込みを止めます。復元時に Windows PowerShell がファイル属性を取得できなくなる場合があるためです。

## ⚙️ 設定（`config.json`）

| キー | 意味 |
|---|---|
| `image` | 静止画像。このフォルダからの相対パスか絶対パス。JPG・PNG・WebP・GIF・AVIF。1〜2MB 程度までを勧めます。 |
| `veil` | 壁紙の上に重ねる画面色の濃さ（0〜100）。大きいほど文字が読みやすく、壁紙は薄くなります。 |
| `sidebar` | `true` でサイドバーを半透明にし、壁紙を透かしてぼかします。 |
| `sidebarVeil` | サイドバーに重ねる画面色の濃さ（0〜100）。既定は 55。 |
| `sidebarBlur` | サイドバーのぼかし（px）。既定は 18。`0` でぼかしなし。 |
| `port` | デスクトップアプリのデバッグ用ポート。 |
| `video` | デスクトップ幅で流すクリップ。空か省略なら動画なし。MP4・WebM・MOV・OGV。 |
| `mobileVideo` | スマホ幅やタッチ画面向けの軽いクリップ。省略時は `video` を使います。 |
| `videoBreakpoint` | この幅（px）以下で `mobileVideo` を使います。既定は 900。 |
| `videoOnReducedMotion` | `static`（既定）は、システムが視差効果の減量を求めているときは静止画像のままにします。`video` なら流します。 |
| `poster` | パッチ方式で、再生が始まるまで表示する静止画像（任意）。 |
| `mobileList` | `true` でスマホのスレッド一覧を半透明にします。 |
| `mobileListVeil`、`mobileListBlur` | 一覧の画面色の濃さ（既定 55）とぼかし（px、既定 4）。 |
| `mobileListBackdrop` | 開いた一覧の後ろを暗くする度合い（0〜100）。既定は 8。 |
| `mobileListHideBehind` | `true` で、スマホの一覧が開いている間は会話を隠します。 |
| `mobileListHighContrast` | 既定は `false`。ダークテーマで半透明のスマホ一覧を使うとき、`true` で未選択の文字、時刻、操作アイコンを明るくします。 |
| `patch.attach` | `auto`（既定）、`script`、`page`。上の2つの方法に対応します。 |
| `patch.dirs` | パッチを当てるフォルダ。アプリのルートからの相対で指定します。 |
| `patch.script` | 既存の壁紙スクリプトの名前。既定は `m3-wallpaper.js`。 |
| `patch.file`、`patch.page` | `page` 方式で使うスクリプトファイルとページ。既定は `t3code-wallpaper.js` と `index.html`。 |
| `patch.mediaUrl` | クリップを置き、読み込む場所。既定は `/wallpapers`。 |

## 🎬 動画壁紙

- クリップは静止画像の上、アプリの下のレイヤーで再生します。音なし、インライン再生、ループ、ウィンドウ全体を必ず覆います（`object-fit: cover`）。
- ブラウザが再生を拒んだときは静止画像のまま残り、最初のタップ・クリック・キー入力で再生が始まります。システムが一時停止したあとも同じです。
- クリップを読み込めない・デコードできないときは取り除き、静止画像を残します。
- スマホ幅（900px 以下）やタッチ画面では `mobileVideo` を使います。未設定の場合は `video` を使います。
- クリップは音声なしの H.264 MP4 にしてください。例:

```bash
ffmpeg -i input.mov -an -c:v libx264 -profile:v high -pix_fmt yuv420p -crf 25 -movflags +faststart output.mp4
```

スマホ用は数MB程度に収めます。デスクトップアプリではクリップをデバッグポート経由で渡すため、1本あたり 64MiB までです。

## 📱 スマホのスレッド一覧

スマホではスレッド一覧が、会話の上に開くシートになります。`mobileList` をオンにすると、シートは画面色 55%・ぼかし 4px になり、背景の暗くずみとぼかしはほぼなくなって（黒 8%）、一覧が開いている間は後ろの会話が隠れます。一覧に透けるのは壁紙だけです。

## 🔍 確認・再適用・取り外し

デスクトップアプリ:

```bash
node inject.mjs --check
node inject.mjs --restore
```

壁紙はアプリの起動時に一度だけ適用され、常駐プロセスは残りません。アプリ内で再読み込みしたら、もう一度ショートカットから起動してください。完全に外すときは `--restore` を実行し、次回は通常のショートカットから起動します。

Web ビルド: `check` は、すべてのフォルダが適用済みで設定と一致しているか、どれも未適用かのときに 0 で終わります。それ以外では `apply` か `restore` をもう一度実行するよう表示します。`--json` だと同じ結果をスクリプトから読めます。

## 🧠 仕組み

- デスクトップアプリ: `--remote-debugging-port` を 127.0.0.1 限定で付けて起動し、`inject.mjs` が Chrome DevTools Protocol で接続して、スタイル要素・クリップ・小さなスクリプトを追加します。そのポートは、同じPC上の他のプログラムがアプリを操作できる状態になります。気になる場合は、壁紙が要らない時は通常のショートカットで起動してください。
- Web ビルド: `patch.mjs` が書き込むのは目印付きのブロックかスクリプト、目印付きの行、クリップだけです。アプリの更新でビルドが置き換わるとそれらは消えます。`check` でわかり、`apply` で入れ直せます。
- どちらの方法も、同じ小さなスクリプトと同じスタイル規則を使います。アプリの更新で画面の構造が変わると、壁紙が効かなくなることがあります。

同梱のブラウザテストはテスト用ページで動きます。上の画面は別途、T3 Code の Web フロントエンドで動画の再生、一覧の開閉、パッチの復元を確認したときのものです。

## 🧪 テスト

```bash
npm run test:unit
npm run test:e2e
npm run test:readme
```

ユニットテストは設定、スタイル規則、適用・再適用・復元の組み合わせ、パスのガードを確認します。ブラウザテストはヘッドレスの Chrome か Edge を起動するので、どちらかが必要です。見つからないときは `T3WP_TEST_BROWSER` にパスを指定してください。なければスキップします。README の検査には Python 3.10 以上が要ります。テストが書き込むのはシステムの一時フォルダーの下に新しく作るフォルダだけです。場所は `T3WP_TEST_TMP` で変えられます。テストはリンクを作らないので、リンクとハードリンクのケースはファイルのメタデータを模擬して確認します。

`node tools/make-samples.mjs` で見本クリップを再生成できます（ffmpeg が必要です）。

## 📋 必要なもの

- Node.js 22 以上。npm パッケージは不要です。
- デスクトップアプリ: Windows と T3 Code (Nightly)。
- Web ビルド: 書き込めるフォルダ。テストを実行したのは Windows だけです。

## 📄 ライセンス

- コードと見本クリップ: MIT（`LICENSE`）。クリップは `tools/make-samples.mjs` の生成物で、第三者の素材は含みません。
- `wallpaper.jpg` は、T3 Code のリポジトリ（MIT、© 2026 T3 Tools Inc.）にあった `custom-header-backdrop.png` を JPEG に縮めたものです。好きな画像に差し替えてかまいません。
- T3 Code は T3 Tools Inc. の製品です。このプロジェクトは同社と関係ありません。

T3 Code の画面と元の壁紙については [T3 Tools のライセンス](THIRD_PARTY_NOTICES.md)をご覧ください。
