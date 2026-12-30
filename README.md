<p align="center">
  <img src="assets/header.svg" alt="T3 Code Wallpaper — image or video behind T3 Code, with a frosted-glass sidebar" width="1280">
</p>

<p align="center">
  <a href="https://github.com/Sunwood-ai-labs/t3code-wallpaper/actions/workflows/ci.yml"><img src="https://github.com/Sunwood-ai-labs/t3code-wallpaper/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/Sunwood-ai-labs/t3code-wallpaper/blob/main/LICENSE"><img src="https://img.shields.io/github/license/Sunwood-ai-labs/t3code-wallpaper" alt="License: MIT"></a>
  <a href="https://nodejs.org/en/about/previous-releases"><img src="https://img.shields.io/badge/Node.js-22%2B-5FA04E?logo=nodedotjs&logoColor=white" alt="Node.js 22 or later"></a>
</p>

<p align="center">
  <a href="README.md"><img src="assets/language-en-active.svg" alt="English — selected" width="92" height="32"></a>
  <a href="README.ja.md"><img src="assets/language-ja.svg" alt="日本語" width="86" height="32"></a>
</p>

<h1 align="center">T3 Code Wallpaper</h1>

<p align="center"><strong>Put your own image or video behind T3 Code, with a frosted-glass sidebar.</strong></p>

<p align="center">
  <img src="docs/list-en.png" width="460" alt="Single-line threads grouped by project over a night sky">
</p>

Open the list to hide the conversation and keep the stars in view. Tap the top-left button to return to the thread.

<p align="center">
  <img src="docs/threads-en.gif" width="390" alt="Four seconds of moving wallpaper as the list closes and opens again">
</p>

On desktop, a landscape clip brings the moon and the open book into view.

<p align="center">
  <img src="docs/library-en.png" width="1320" alt="The moonlit library behind the desktop chat and sidebar">
</p>

Captured in an isolated Chromium session using the real web frontend with fictional conversations, projects and environment data. The phone view uses a 390 × 844 browser viewport. The GIF and desktop image end above the composer.

<details>
<summary>Recreate the night sky wallpaper</summary>

Use an isolated Web build of pingdotgg/t3code at b04a1049af3a1d33ac37f7da6d01d90894575278 with the wallpaper patch in this repository. The screenshots use fictional projects and conversations.

1. Run the commands below from the patch root to generate silent clips separately from the bundled wallpaper.jpg. Artwork © 2026 T3 Tools Inc., MIT. Include the copyright and permission notice in THIRD_PARTY_NOTICES.md when redistributing.
2. Save the JSON below as demo.json in the same folder and apply to the isolated build using the final commands. Replace the placeholder with the absolute path of the root containing apps/web/dist. The optional mobileListHighContrast setting defaults to false.
3. Choose English in Settings → General → Display → Language and select Iris dark. In Labs for all projects and all environments, enable Boring sidebar (group by project) and disable Two-line folder rows. At 390 × 844 CSS pixels and 2× device scale, open the list from the top left after sync. The sheet measured 378 CSS pixels. Keep the video playing and check the scene around 3 seconds. Pausing fades back to the still image.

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

**Two ways to use it.** On the desktop app, a small script adds the wallpaper to the running app and leaves its files alone. On a web build that you serve yourself, a patch adds one marked block (or one script file) and takes it back out byte for byte. On phones, the thread list can show the wallpaper instead of the conversation behind it.

## 🚀 Desktop app

1. Install [Node.js](https://nodejs.org/en/about/previous-releases) 22 or later and T3 Code (Nightly) under `%LOCALAPPDATA%\Programs\t3code`.
2. Clone or download this repository and put your picture in it as `wallpaper.jpg`, or point `image` in `config.json` to any JPG or PNG.
3. Make a shortcut to `launch.bat`, for example on the desktop, and start T3 Code from it. A normal shortcut starts the app without the wallpaper. If T3 Code is already running normally, quit it first.

For a video, set `video` in `config.json`. The bundled sample clips work right away:

```json
"video": "samples/sample-video.mp4",
"mobileVideo": "samples/sample-video-mobile.mp4"
```

## 🌐 Web build you serve yourself

`patch.mjs` works on an unpacked build, for example the `dist` folders of a checkout or a self-hosted copy. It needs Node.js and nothing else.

```bash
node patch.mjs <app root> apply --config config.json --dry-run
node patch.mjs <app root> apply --config config.json
node patch.mjs <app root> check --config config.json
node patch.mjs <app root> restore --config config.json
```

The dry run lists every file and folder that would change and writes nothing.

- **Folders.** By default `apps/web/public`, `apps/web/dist` and `apps/server/dist/client` (`patch.dirs`).
- **With a wallpaper script.** When a folder holds `m3-wallpaper.js`, the patch appends one marked block to it and adds the clips next to the wallpapers. Everything else in the file stays as it is.
- **Without one.** When there is no such script, the patch adds `t3code-wallpaper.js` and one marked line before `</head>` in `index.html`. The script draws the still image, the veil, the frosted sidebar, the clip and the phone list by itself.
- **Never touched.** `m3-wallpaper.css`, `m3-wallpaper-config.json` and every other file. In `index.html` only the one marked line is added or removed, so elements that other patches put in stay where they are.
- **Re-apply.** Running `apply` again with the same settings writes nothing. With changed settings it replaces the block and the clips, and removes clips it added earlier that are no longer listed.
- **Restore.** Removes exactly what the patch added. A clip or script that someone changed in the meantime is kept and reported. When a page or script was edited elsewhere, only the marked line or block is taken out.

**Nothing outside the target is changed.** Before the first write, every path the run would create, rewrite or remove is inspected: the app root, each folder above it and down to the target, temporary files and clips included. If any of them is a link (junction, symbolic link or another reparse point), a file with several hard links, outside the app root, or cannot be inspected, the whole run stops and writes nothing. On Windows the file attributes are read with PowerShell; if that query fails, the run stops as well. If one folder is refused or in an unexpected state, the other folders are not written either.

A folder that still carries another video wallpaper patch (for example `m3-wallpaper-video.css`) is refused. Restore that patch with its own tool first.

**Windows path limit.** Choose a short app root. Before applying, run the dry run above. If any new file or folder path reaches 260 UTF-16 code units, including a temporary name ending in `.t3wp-tmp`, the patch stops before writing to any target. Windows PowerShell may be unable to inspect these files during restore.

## ⚙️ Settings (`config.json`)

| Key | Meaning |
|---|---|
| `image` | Still image, relative to this folder or absolute. JPG, PNG, WebP, GIF or AVIF. Keep it to about 1–2 MB. |
| `veil` | Opacity of the theme color laid over the wallpaper, 0–100. Higher means more readable text and a fainter wallpaper. |
| `sidebar` | `true` makes the sidebar translucent and blurs the wallpaper behind it. |
| `sidebarVeil` | Opacity of the theme color over the sidebar, 0–100. Default 55. |
| `sidebarBlur` | Sidebar blur in px. Default 18. `0` disables blur. |
| `port` | Debug port for the desktop app. |
| `video` | Clip for desktop-sized windows. Empty or omitted means no video. MP4, WebM, MOV or OGV. |
| `mobileVideo` | Lighter clip for phone-sized windows and touch screens. Falls back to `video` when omitted. |
| `videoBreakpoint` | Width in px from which `mobileVideo` is used. Default 900. |
| `videoOnReducedMotion` | `static` (default) keeps the still image when the system asks for reduced motion; `video` plays anyway. |
| `poster` | Optional still image for patch mode, shown until the clip plays. |
| `mobileList` | `true` makes the phone thread list translucent. |
| `mobileListVeil`, `mobileListBlur` | Theme color opacity (default 55) and blur in px (default 4) of the phone thread list. |
| `mobileListBackdrop` | Darkening behind the open thread list, 0–100. Default 8. |
| `mobileListHideBehind` | `true` hides the conversation while the phone thread list is open. |
| `mobileListHighContrast` | Defaults to `false`. Set to `true` to brighten unselected labels, times and controls on the translucent phone list in dark mode. |
| `patch.attach` | `auto` (default), `script` or `page`. See the two ways above. |
| `patch.dirs` | Folders to patch, relative to the app root. |
| `patch.script` | Name of the existing wallpaper script. Default `m3-wallpaper.js`. |
| `patch.file`, `patch.page` | Script file and page used by the `page` way. Default `t3code-wallpaper.js` and `index.html`. |
| `patch.mediaUrl` | Where the clips are placed and loaded from. Default `/wallpapers`. |

## 🎬 Video wallpaper

- The clip plays in a layer above the still image and behind the app. It is muted, plays inline, loops and always covers the whole window (`object-fit: cover`).
- If the browser refuses to start it, the still image stays and the first tap, click or key press starts the clip. The same happens after the system paused it.
- If the clip cannot be loaded or decoded, it is removed and the still image stays.
- A phone-sized window (900 px or narrower) or a touch screen gets `mobileVideo`, when configured. Otherwise it uses `video`.
- Use H.264 MP4 without sound, for example:

```bash
ffmpeg -i input.mov -an -c:v libx264 -profile:v high -pix_fmt yuv420p -crf 25 -movflags +faststart output.mp4
```

Keep the phone clip to a few MB. The desktop app hands the clip over its debug port, so each clip there is limited to 64 MiB.

## 📱 Phone thread list

On a phone the thread list opens as a sheet over the conversation. With `mobileList` on, the sheet takes 55% theme color and a 4 px blur, the backdrop stops dimming and blurring the wallpaper (8% black), and the conversation behind the list is hidden while it is open. Only the wallpaper shows through the list.

## 🔍 Check, re-apply and remove

Desktop app:

```bash
node inject.mjs --check
node inject.mjs --restore
```

The wallpaper is applied once when the app starts, and no background process is left running. After a reload inside the app, start from the shortcut again to re-apply. To remove it for good, use `--restore` and start the app from its normal shortcut next time.

Web build: `check` exits with 0 when every folder is applied and matches the settings, or when none is. Otherwise it says whether to run `apply` or `restore` again. `--json` gives the same result for scripts.

## 🧠 How it works

- Desktop app: the app starts with `--remote-debugging-port` bound to 127.0.0.1, and `inject.mjs` connects over the Chrome DevTools Protocol to add a style element, the clip and a small script. That port lets other programs on the same PC drive the app. If that concerns you, start the app from the normal shortcut when you do not need the wallpaper.
- Web build: `patch.mjs` writes only the marked block or script, the marked line and the clips. An app update that replaces the build removes them; `check` shows it, and `apply` adds them again.
- Both ways use the same small in-page script and the same style rules. If an app update changes the page structure, the wallpaper may stop working.

The automated browser tests use a fixture page. A separate check in the T3 Code web frontend covered playback, opening and closing the list, and restoring the original build.

## 🧪 Tests

```bash
npm run test:unit
npm run test:e2e
npm run test:readme
```

The unit tests cover the settings, the style rules, the apply / re-apply / restore matrix and the path guard. The browser tests start a headless Chrome or Edge and need one to be installed; set `T3WP_TEST_BROWSER` to its path if it is not found. They are skipped when there is none. The README check needs Python 3.10 or later. Tests only write into a fresh folder under the system temp directory; set `T3WP_TEST_TMP` to choose another place. Link and hard-link cases are checked with simulated file metadata, because the tests do not create links.

`node tools/make-samples.mjs` regenerates the sample clips (needs ffmpeg).

## 📋 Requirements

- Node.js 22 or later. No npm packages.
- Desktop app: Windows and T3 Code (Nightly).
- Web build: a folder you can write to. The tests were run on Windows only.

## 📄 License

- Code and sample clips: MIT (`LICENSE`). The clips are generated by `tools/make-samples.mjs` and contain no third-party material.
- `wallpaper.jpg` is a JPEG downscale of `custom-header-backdrop.png` from the T3 Code repository (MIT, © 2026 T3 Tools Inc.). Replace it with any image you like.
- T3 Code is a product of T3 Tools Inc. This project is not affiliated with it.

See the [T3 Tools license](THIRD_PARTY_NOTICES.md) for the T3 Code interface and original wallpaper.
