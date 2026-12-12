# Nyx Browser (prototype)

متصفح سطح مكتب مبني على كروميوم عن طريق Electron: تبويبات، شريط عنوان، رجوع/تقدّم/تحديث،
وصفحة بداية داكنة بهوية Nyx. النسخة دي أول بروتوتايب شغّال، بتفتح صفحات حقيقية على النت.

A Chromium desktop browser shell: tabs, omnibox, back/forward/reload, dark branded start page.
Real pages load in real tabs. Chromium M156 / Electron 45.

## Run it on Windows

1. Install Node.js LTS (20 or newer) from nodejs.org.
2. In this folder:
   ```
   npm install
   npm start
   ```
3. To produce a standalone folder with `Nyx Browser.exe`:
   ```
   npm run pack:win
   ```
   Output lands in `dist/Nyx Browser-win32-x64/`. Double-click `Nyx Browser.exe`.

## Search

Typing words instead of an address sends the query to DuckDuckGo and loads the real results page.
On a results page the address bar shows the search words themselves, like Chrome does, and it flips
to right-to-left for Arabic queries. The engine is one line in `main.js` (`searchUrl`).

## Shortcuts

| Action | Keys |
| --- | --- |
| New tab | Ctrl+T |
| Close tab | Ctrl+W |
| Focus address bar | Ctrl+L |
| Reload | Ctrl+R |
| DevTools | F12 |

## How it is built

- `main.js` — Electron main process: window, tab manager, one `WebContentsView` per tab.
- `ui/index.html` + `chrome.css` + `chrome.js` — the browser chrome itself (tabs, toolbar, address bar).
- `ui/newtab.html` — the start page.
- `preload.js` — the only bridge between the chrome UI and the main process (no Node in the UI).

Security defaults: every tab runs with `contextIsolation: true`, `nodeIntegration: false`,
`sandbox: true`, and no preload, so page code never touches Node. The chrome UI is the only
privileged surface, and it talks to the main process over one narrow IPC channel.
Page titles and favicons are treated as untrusted: titles are rendered as text only.

## Not built yet (next steps)

- Menu button, bookmarks, history, downloads page.
- Session restore and a tab strip that scrolls when tabs overflow.
- Auto-update + Windows code signing (needed before anyone else installs it).
- Widevine DRM (Netflix/Spotify will not play) and Chrome extension support (Electron exposes a subset).
