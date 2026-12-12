'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, nativeTheme, shell, session, clipboard, Menu, dialog, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Store } = require('./lib/store');
const { Blocker } = require('./lib/blocker');
const { Updater } = require('./lib/updater');
const { SecureStore } = require('./lib/secure-store');
const { NyxPackage } = require('./lib/nyxext');
const ChromeImport = require('./lib/chrome-import');
const Lock = require('./lib/lock');

const BOOT_T0 = Date.now();

// A raw "Uncaught Exception" dialog is never acceptable for a normal user:
// log it, and say something short in Arabic instead.
let crashTold = false;
function reportCrash(where, err) {
  try { console.error('[crash]', where, err && err.stack ? err.stack : err); } catch (_) {}
  if (crashTold) return;
  crashTold = true;
  setTimeout(() => { crashTold = false; }, 60000);
  try {
    if (typeof setBanner === 'function') {
      setBanner({ kind: 'warn', version: '', text: 'حصلت مشكلة صغيرة في المتصفح واتصلحت لوحدها. لو حاجة مش شغالة، اقفل التاب وافتحها تاني.', action: '' });
    }
  } catch (_) {}
}
// Wrap every IPC handler so a crash names its channel in the log instead of
// reaching the user as a raw exception dialog.
const _ipcHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, fn) => _ipcHandle(channel, async (...args) => {
  try { return await fn(...args); } catch (e) { reportCrash('ipc.handle:' + channel, e); return null; }
});
const _ipcOn = ipcMain.on.bind(ipcMain);
ipcMain.on = (channel, fn) => _ipcOn(channel, (...args) => {
  try { fn(...args); } catch (e) { reportCrash('ipc.on:' + channel, e); }
});

process.on('uncaughtException', (err) => reportCrash('uncaughtException', err));
process.on('unhandledRejection', (err) => reportCrash('unhandledRejection', err));
const TABSTRIP = 44;
const TOOLBAR = 56;
const BANNER_H = 36;
const CHROME_H = TABSTRIP + TOOLBAR;
const UI = path.join(__dirname, 'ui');
const NEWTAB = path.join(UI, 'newtab.html');
const WELCOME = path.join(UI, 'welcome.html');
const INTERNAL = path.join(UI, 'internal.html');
const INTERNAL_PRELOAD = path.join(__dirname, 'internal-preload.js');
const PANEL_PRELOAD = path.join(__dirname, 'panel-preload.js');
const SIDE_PRELOAD = path.join(__dirname, 'side-preload.js');
const SIDE_W = 380;

const ENGINES = {
  duckduckgo: { label: 'DuckDuckGo', search: 'https://duckduckgo.com/?q=', host: 'duckduckgo.com' },
  google: { label: 'Google', search: 'https://www.google.com/search?q=', host: 'google.com' },
  bing: { label: 'Bing', search: 'https://www.bing.com/search?q=', host: 'bing.com' }
};

const SETTINGS_DEFAULT = {
  engine: 'duckduckgo',
  theme: 'dark',
  blocker: true,
  doNotTrack: true,
  restoreSession: true,
  clearOnExit: false,
  allowlist: [],
  updateOwner: 'Mohameddd20',
  updateRepo: 'nyx-browser',
  updateAuto: true,
  profileName: '',
  onboarded: false,
  devtools: false,
  aiEndpoint: '',
  aiModel: '',
  aiLanguage: 'العربية',
  darkSites: [],
  pinnedExts: [],
  permissions: {},
  mode: 'pro',
  modeChosen: false,
  sleepOn: true,
  sleepAfterMin: 30,
  lockOn: false
};

let win = null;
let panel = null;
let panelKind = null;
let panelAnchor = null;
let side = null;
let sideOpen = false;
let sideLoaded = false;
let sideState = { status: 'idle', mode: '', result: '', error: '', meta: null, pending: null };
let secure = null;
let sessionKey = '';
let extensions = null;
let extErrors = {};
const tabs = new Map();
let order = [];
let activeId = null;
let seq = 0;
let dlSeq = 0;

let settings;
let bookmarks;
let history;
let downloads;
let sessionState;
let resumeState;
let blocker;
let updater;
let blockedTotal = 0;
let banner = null;
let locked = false;
let lockRec = null;
let lockFails = 0;
let lockNotBefore = 0;
let sleepTimer = null;
let lockSkipOnce = false;

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };

function displayUrl(u) {
  if (!u) return '';
  if (u.startsWith('file:')) {
    const hash = u.split('#')[1] || '';
    if (hash.startsWith('/')) return 'nyx:/' + hash;
    return '';
  }
  try {
    const url = new URL(u);
    const engine = ENGINES[settings.get().engine];
    if (engine && new RegExp('(^|\\.)' + engine.host.replace('.', '\\.') + '$', 'i').test(url.hostname) && url.searchParams.get('q')) {
      return url.searchParams.get('q');
    }
  } catch (_) {}
  return u;
}

function searchUrl(q) {
  const engine = ENGINES[settings.get().engine] || ENGINES.duckduckgo;
  return engine.search + encodeURIComponent(q);
}

function normalize(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  if (/^(https?|file|about):/i.test(s)) return s;
  const nyx = s.match(/^nyx:\/{1,2}(bookmarks|history|downloads|settings|newtab|extensions|shortcuts)$/i);
  if (nyx) return internalUrl(nyx[1]);
  if (/^localhost(:\d+)?(\/|$)/i.test(s)) return 'http://' + s;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#].*)?$/i.test(s)) return 'https://' + s;
  return searchUrl(s);
}

const internalUrl = (page) => 'file://' + INTERNAL + '#/' + page;

/* ------------------------------------------------------------------ layout */

const chromeHeight = () => CHROME_H + (banner ? BANNER_H : 0);

function layout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const top = chromeHeight();
  const tabW = sideOpen ? Math.max(320, w - SIDE_W) : w;
  for (const t of tabs.values()) {
    if (!t.view) continue;
    const isActive = t.id === activeId && !locked;
    t.view.setVisible(isActive);
    if (isActive) t.view.setBounds({ x: 0, y: top, width: tabW, height: Math.max(0, h - top) });
  }
  if (side) {
    side.setVisible(sideOpen);
    if (sideOpen) side.setBounds({ x: Math.max(0, w - SIDE_W), y: top, width: SIDE_W, height: Math.max(0, h - top) });
  }
}

let pushTimer = null;
function schedulePush() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => { pushTimer = null; pushState(); }, 120);
}

function pushState() {
  if (!win || win.isDestroyed()) return;
  const t = tabs.get(activeId);
  const s = settings.get();
  const site = t ? hostOf(t.url) : '';
  const payload = {
    tabs: order.map((id) => {
      const x = tabs.get(id);
      return { id, title: x.title, loading: x.loading, url: x.url, favicon: x.favicon || '', internal: !!x.internal, sleeping: !!x.sleeping };
    }),
    activeId,
    url: t && t.url && !t.url.startsWith('file:') ? t.url : '',
    display: t ? displayUrl(t.url) : '',
    loading: t ? t.loading : false,
    canBack: t ? t.history.canGoBack() : false,
    canForward: t ? t.history.canGoForward() : false,
    blocked: t ? t.blocked : 0,
    blockedTotal,
    site,
    extActions: extList().filter((e) => e.enabled && e.pinned && e.action && e.action !== 'none')
      .map((e) => ({ id: e.id, name: e.name, action: e.action })),
    blockerOnSite: !!s.blocker && !s.allowlist.includes(site),
    blockerGlobal: !!s.blocker,
    bookmarked: !!(t && bookmarks.get().some((b) => b.url === t.url)),
    engine: s.engine,
    theme: s.theme,
    profileName: s.profileName || '',
    sideOpen,
    banner,
    update: lastUpd || (updater ? updater.status() : null),
    locked,
    mode: s.mode || 'pro',
    chromeHeight: chromeHeight()
  };
  win.webContents.send('state', payload);
  if (panel && panelKind) sendPanelData();
  pushSide();
}

/* ------------------------------------------------------------------- tabs */

function hardReload() {
  const t = current();
  if (t) t.view.webContents.reloadIgnoringCache();
}

function cycleTab(dir) {
  const ids = order.slice();
  if (ids.length < 2) return;
  const i = Math.max(0, ids.indexOf(activeId));
  selectTab(ids[(i + dir + ids.length) % ids.length]);
}

function jumpTab(n) {
  const ids = order.slice();
  if (!ids.length) return;
  const idx = n === 9 ? ids.length - 1 : Math.min(n - 1, ids.length - 1);
  selectTab(ids[idx]);
}

function notBuilt(name) {
  setBanner({ text: name + ' لسه مش متبني في النسخة دي.', action: null });
}

function hookKeys(wc) {
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = input.control || input.meta;
    const key = (input.key || '').toLowerCase();
    const t = tabs.get(activeId);
    const take = () => event.preventDefault();

    if (input.key === 'Escape') {
      if (panel) { take(); closePanel(); }
      else if (t && t.view && t.loading) { take(); t.view.webContents.stop(); }
    }
    else if (mod && input.shift && key === 'r') { take(); hardReload(); }
    else if (mod && input.shift && key === 't') { take(); restoreLastClosed(); }
    else if (mod && input.shift && key === 'b') { take(); notBuilt('شريط المفضلة'); }
    else if (mod && input.shift && key === 's') { take(); toggleSide(); }
    else if (mod && input.shift && key === 'l') { take(); lockNow(); }
    else if (mod && input.shift && key === 'i') { take(); toggleDevtools(); }
    else if (mod && input.shift && key === 'delete') { take(); notBuilt('مسح بيانات التصفح'); }
    else if (mod && input.shift && key === 'n') { /* incognito is not built: leave the key unbound */ }
    else if (mod && input.shift && key === 'tab') { take(); cycleTab(-1); }
    else if (mod && key === 'tab') { take(); cycleTab(1); }
    else if (mod && /^[1-9]$/.test(key)) { take(); jumpTab(Number(key)); }
    else if (mod && key === 't') { take(); createTab(null, { activate: true }); }
    else if (mod && key === 'w') { take(); closeTab(activeId); }
    else if (mod && (key === 'l' || key === 'k')) { take(); win.webContents.focus(); win.webContents.send('focus-address'); }
    else if (mod && key === 'r') { take(); reload(); }
    else if (mod && key === 'd') { take(); toggleBookmark(); }
    else if (mod && key === 'j') { take(); openInternal('downloads'); }
    else if (mod && key === 'h') { take(); openInternal('history'); }
    else if (mod && key === 'f') { take(); notBuilt('دوّر في الصفحة'); }
    else if (mod && input.shift && key === 'o') { take(); openInternal('bookmarks'); }
    else if (mod && key === ',') { take(); openInternal('settings'); }
    else if (mod && !input.shift && key === 's') { take(); savePageAs(); }
    else if (mod && key === 'p') { take(); printPage(); }
    else if (mod && key === 'u') { take(); viewSource(); }
    else if (mod && (key === '+' || key === '=')) { take(); zoomBy(1); }
    else if (mod && key === '-') { take(); zoomBy(-1); }
    else if (mod && key === '0') { take(); zoomReset(); }
    else if (input.key === 'F11') { take(); toggleFullscreen(); }
    else if (input.key === 'F5') { take(); reload(); }
    else if (input.alt && (key === 'f' || key === 'e')) { take(); openPanel('menu'); }
    else if (input.alt && key === 'd') { take(); win.webContents.focus(); win.webContents.send('focus-address'); }
    else if (input.alt && key === 'arrowleft') { take(); back(); }
    else if (input.alt && key === 'arrowright') { take(); forward(); }
    else if (input.key === 'F12') { take(); if (t && t.view) t.view.webContents.toggleDevTools(); }
  });
}


/* --------------------------------------------------------- protected media */

const DRM_PROBE = `(async () => {
  try {
    const vids = Array.from(document.querySelectorAll('video'));
    if (!vids.length) return { drm: false };
    if (typeof navigator.requestMediaKeySystemAccess !== 'function') return { drm: false };
    let noCdm = false;
    try {
      await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{
        initDataTypes: ['cenc'],
        videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }]
      }]);
    } catch (e) { noCdm = true; }
    if (!noCdm) return { drm: false };
    const broken = vids.some((v) => (v.error && v.error.code) || (v.currentSrc && v.readyState === 0 && v.networkState === 3));
    return { drm: !!broken };
  } catch (e) { return { drm: false }; }
})()`;

function wireDrmWatch(tab) {
  const wc = tab.view.webContents;
  let told = false;
  const check = () => {
    if (told || wc.isDestroyed() || tab.internal) return;
    wc.executeJavaScript(DRM_PROBE, true).then((r) => {
      if (r && r.drm && !told && tab.id === activeId) {
        told = true;
        setBanner({
          kind: 'warn',
          version: '',
          text: 'الفيديو محمي بحقوق ومش هيشتغل في المتصفح ده',
          action: 'open-external'
        });
      }
    }).catch(() => {});
  };
  wc.on('did-finish-load', () => { told = false; setTimeout(check, 3500); setTimeout(check, 9000); });
}

function wireTab(tab) {
  const wc = tab.view.webContents;
  wc.on('context-menu', (e, params) => { if (tab.id === activeId) showPageMenu(params || {}); });
  const set = (patch) => { Object.assign(tab, patch); schedulePush(); };

  wc.on('page-title-updated', (_e, title) => set({ title }));
  wc.on('page-favicon-updated', (_e, icons) => { if (icons && icons.length) set({ favicon: icons[0] }); });
  wc.on('did-start-loading', () => set({ loading: true }));
  wc.on('did-finish-load', () => {
    const site = hostOf(tab.url);
    if (site && (settings.get().darkSites || []).includes(site)) applyDark(tab);
  });
  wc.on('did-stop-loading', () => {
    set({ loading: false, history: wc.navigationHistory });
    recordHistory(tab);
    saveSession();
  });
  // Only the main frame owns the tab's address: sub-frames and ad iframes navigate too.
  wc.on('did-navigate', (_e, url, _code, _text, isMainFrame) => {
    if (isMainFrame === false) return;
    set({ url, history: wc.navigationHistory, reading: false, darkKey: null });
  });
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (isMainFrame === false) return;
    set({ url, history: wc.navigationHistory });
  });
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    set({ title: 'تعذّر التحميل', loading: false });
  });
  wc.on('render-process-gone', () => set({ title: 'الصفحة توقفت', loading: false }));
  // A page click should dismiss the panel, but a page that just finished loading
  // grabs focus on its own; that must not close a menu the user just opened.
  wc.on('focus', () => {
    if (panelKind && (Date.now() - panelOpenedAt < 1200 || tab.loading)) return;
    closePanel();
  });

  if (tab.internal) {
    const bounce = (e, url) => {
      if (!url.startsWith('file:')) {
        e.preventDefault();
        createTab(url, { activate: true });
      }
    };
    wc.on('will-navigate', bounce);
    wc.on('will-redirect', bounce);
  } else {
    wc.setWindowOpenHandler(({ url }) => {
      createTab(normalize(url), { activate: true });
      return { action: 'deny' };
    });
  }
  hookKeys(wc);
}

/* --------------------------------------------------------- permissions */

const PERM_LABEL = {
  notifications: 'الإشعارات',
  media: 'الكاميرا والميكروفون',
  geolocation: 'الموقع',
  midiSysex: 'أجهزة MIDI',
  clipboardRead: 'القراءة من الحافظة',
  pointerLock: 'قفل مؤشر الماوس',
  openExternal: 'فتح تطبيق خارجي',
  fullscreen: 'ملء الشاشة',
  unknown: 'إذن'
};

function permHost(url) {
  try { return new URL(url).hostname || ''; } catch (_) { return ''; }
}

function permDecisions() { return settings.get().permissions || {}; }

function permSet(host, permission, value) {
  const all = Object.assign({}, permDecisions());
  all[host] = Object.assign({}, all[host] || {}, { [permission]: value });
  settings.set({ permissions: all });
}

function wirePermissions(ses) {
  ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
    const host = permHost(requestingOrigin || (wc && wc.getURL && wc.getURL()) || '');
    const decided = (permDecisions()[host] || {})[permission];
    if (decided === 'allow') return true;
    if (decided === 'deny') return false;
    if (permission === 'fullscreen' || permission === 'clipboardSanitizedWrite' || permission === 'pointerLock') return true;
    return false;
  });

  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const origin = (details && details.requestingUrl) || (wc && wc.getURL && wc.getURL()) || '';
    const host = permHost(origin);
    const decided = (permDecisions()[host] || {})[permission];
    if (decided === 'allow') { callback(true); return; }
    if (decided === 'deny') { callback(false); return; }
    /* Low-risk, browser-internal permissions that Chrome never prompts for.
       Asking about these would train him to click «سماح» on autopilot. */
    const SILENT_DENY = new Set(['storage-access', 'top-level-storage-access', 'idle-detection', 'window-management', 'background-sync']);
    if (SILENT_DENY.has(permission)) { permSet(host, permission, 'deny'); callback(false); return; }
    const label = PERM_LABEL[permission] || permission;
    dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['مش سماح', 'سماح'],
      defaultId: 1,
      cancelId: 0,
      noLink: true,
      title: 'إذن من الموقع',
      message: host + ' عايز إذن: ' + label,
      detail: 'القرار هيتحفظ للموقع ده، ومش هنسألك تاني.'
    }).then(({ response }) => {
      const allow = response === 1;
      permSet(host, permission, allow ? 'allow' : 'deny');
      callback(allow);
    }).catch(() => callback(false));
  });
}

/* ------------------------------------------------------ browser identity */

function chromeBrands() {
  const v = process.versions.chrome || '0.0.0.0';
  const major = v.split('.')[0];
  const platform = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';
  return {
    platform,
    brands: [
      { brand: 'Google Chrome', version: major },
      { brand: 'Chromium', version: major },
      { brand: 'Not.A/Brand', version: '24' }
    ],
    fullVersionList: [
      { brand: 'Google Chrome', version: v },
      { brand: 'Chromium', version: v },
      { brand: 'Not.A/Brand', version: '24.0.0.0' }
    ],
    fullVersion: v
  };
}

function applyBrowserIdentity(wc, done) {
  let fired = false;
  const go = () => { if (!fired) { fired = true; try { done(); } catch (_) {} } };
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
    const b = chromeBrands();
    wc.debugger.sendCommand('Emulation.setUserAgentOverride', {
      userAgent: wc.getUserAgent(),
      acceptLanguage: 'en-US,en',
      platform: process.platform === 'win32' ? 'Win32' : 'Linux x86_64',
      userAgentMetadata: {
        brands: b.brands,
        fullVersionList: b.fullVersionList,
        fullVersion: b.fullVersion,
        platform: b.platform,
        platformVersion: '10.0.0',
        architecture: 'x86',
        model: '',
        mobile: false,
        bitness: '64',
        wow64: false
      }
    }).catch(() => {});
  } catch (e) { console.log('[identity]', e && e.message); }
  setTimeout(go, 900);
  setTimeout(go, 2500);
}

/* ------------------------------------------------------- session cookies */

const SESSION_COOKIES_KEY = 'sessionCookies';
const SESSION_COOKIE_TTL = 30 * 24 * 3600 * 1000;
const SESSION_COOKIE_MAX = 300;

function sessionCookieMap() { return secure.get(SESSION_COOKIES_KEY) || {}; }

function parseSetCookie(header) {
  const parts = String(header).split(';').map((x) => x.trim());
  const first = parts.shift() || '';
  const eq = first.indexOf('=');
  if (eq <= 0) return null;
  const out = {
    name: first.slice(0, eq).trim(),
    value: first.slice(eq + 1).trim(),
    domain: '', path: '/', secure: false, httpOnly: false, sameSite: 'lax',
    session: true, expired: false
  };
  for (const attr of parts) {
    const i = attr.indexOf('=');
    const k = (i < 0 ? attr : attr.slice(0, i)).trim().toLowerCase();
    const v = i < 0 ? '' : attr.slice(i + 1).trim();
    if (k === 'expires') {
      out.session = false;
      const t = Date.parse(v);
      if (!isNaN(t) && t <= Date.now()) out.expired = true;
    } else if (k === 'max-age') {
      out.session = false;
      if (Number(v) <= 0) out.expired = true;
    } else if (k === 'path') out.path = v || '/';
    else if (k === 'domain') out.domain = v.replace(/^\./, '');
    else if (k === 'secure') out.secure = true;
    else if (k === 'httponly') out.httpOnly = true;
    else if (k === 'samesite') out.sameSite = (v || 'lax').toLowerCase();
  }
  return out;
}

function captureSessionCookies(ses) {
  ses.webRequest.onHeadersReceived((details, cb) => {
    try {
      const h = details.responseHeaders || {};
      const raw = h['set-cookie'] || h['Set-Cookie'];
      if (raw && raw.length) {
        let url = null;
        try { url = new URL(details.url); } catch (_) {}
        const localOk = url && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
        if (url && (url.protocol === 'https:' || localOk)) {
          const all = Object.assign({}, sessionCookieMap());
          let dirty = false;
          for (const line of raw) {
            const c = parseSetCookie(line);
            if (!c) continue;
            const hostOnly = !c.domain;
            const domain = c.domain || url.hostname;
            const key = domain + '|' + c.path + '|' + c.name;
            if (c.expired) { if (all[key]) { delete all[key]; dirty = true; } continue; }
            if (!c.session) { if (all[key]) { delete all[key]; dirty = true; } continue; }
            all[key] = {
              name: c.name, value: c.value, domain, path: c.path,
              secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite,
              hostOnly, savedAt: Date.now()
            };
            dirty = true;
          }
          if (dirty && secure.available()) {
            const now = Date.now();
            for (const k of Object.keys(all)) if (now - (all[k].savedAt || 0) > SESSION_COOKIE_TTL) delete all[k];
            const keys = Object.keys(all);
            if (keys.length > SESSION_COOKIE_MAX) {
              keys.sort((a, b) => (all[a].savedAt || 0) - (all[b].savedAt || 0));
              for (const k of keys.slice(0, keys.length - SESSION_COOKIE_MAX)) delete all[k];
            }
            secure.set(SESSION_COOKIES_KEY, all);
          }
        }
      }
    } catch (_) {}
    cb({ responseHeaders: details.responseHeaders });
  });
}

async function restoreSessionCookies(ses) {
  const all = sessionCookieMap();
  const keys = Object.keys(all);
  if (!keys.length) return 0;
  let n = 0;
  for (const k of keys) {
    const c = all[k];
    if (!c || !c.domain || !c.name) continue;
    const url = (c.secure ? 'https://' : 'http://') + c.domain + (c.path || '/');
    const sameSite = c.sameSite === 'none' ? 'no_restriction' : c.sameSite === 'strict' ? 'strict' : 'lax';
    try {
      await ses.cookies.set({
        url,
        name: c.name,
        value: c.value,
        domain: c.hostOnly ? undefined : '.' + c.domain,
        path: c.path || '/',
        secure: !!c.secure,
        httpOnly: !!c.httpOnly,
        sameSite
      });
      n++;
    } catch (_) {}
  }
  return n;
}

/* --------------------------------------------------------- scam warning */

const SCAM_JS = `(() => {
  const pw = document.querySelector('input[type=password]');
  const card = document.querySelector('input[autocomplete="cc-number"], input[name*="card" i][inputmode="numeric"], input[id*="card" i][inputmode="numeric"]');
  return { password: !!pw, card: !!card, host: location.hostname, https: location.protocol === 'https:' };
})()`;

const SCAM_TRUSTED = new Set([
  'google.com', 'youtube.com', 'facebook.com', 'instagram.com', 'whatsapp.com', 'microsoft.com',
  'apple.com', 'amazon.com', 'wikipedia.org', 'github.com', 'x.com', 'twitter.com', 'linkedin.com',
  'netflix.com', 'paypal.com', 'yahoo.com', 'openai.com', 'telegram.org', 'cloudflare.com',
  'noon.com', 'jumia.com.eg', 'amazon.eg', 'instapay.com', 'banquemisr.com', 'nbe.com.eg'
]);

const scamAge = new Map(); // host -> { at, days }

function hostBase(host) {
  const parts = String(host || '').toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  return parts.slice(-2).join('.');
}

function scamSignals(host, isHttps) {
  const out = [];
  const h = String(host || '').toLowerCase();
  const base = hostBase(h);
  if (!isHttps) out.push('الموقع مش مؤمّن (http)');
  if (h.includes('xn--')) out.push('اسم الموقع بحروف مش عربية (احتمال تشابه)');
  if (SCAM_TRUSTED.has(base)) return { trusted: true, signals: [] };
  const brand = [...SCAM_TRUSTED].find((b) => b.split('.')[0].length > 4 && h.includes(b.split('.')[0]) && base !== b);
  if (brand) out.push('اسم ' + brand.split('.')[0] + ' جوّه عنوان مش بتاعه');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) out.push('عنوان IP بدل اسم موقع');
  return { trusted: false, signals: out };
}

async function scamDomainAge(host) {
  const base = hostBase(host);
  const hit = scamAge.get(base);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.days;
  try {
    const res = await net.fetch('https://rdap.org/domain/' + base, { headers: { accept: 'application/rdap+json' } });
    if (!res.ok) { scamAge.set(base, { at: Date.now(), days: null }); return null; }
    const j = await res.json();
    const events = Array.isArray(j.events) ? j.events : [];
    const reg = events.find((e) => e.eventAction === 'registration');
    if (!reg || !reg.eventDate) { scamAge.set(base, { at: Date.now(), days: null }); return null; }
    const days = Math.floor((Date.now() - Date.parse(reg.eventDate)) / 86400000);
    scamAge.set(base, { at: Date.now(), days: Number.isFinite(days) ? days : null });
    return Number.isFinite(days) ? days : null;
  } catch (_) { scamAge.set(base, { at: Date.now(), days: null }); return null; }
}

function wireScamWatch(tab) {
  const wc = tab.view.webContents;
  let warned = false;
  const run = async () => {
    if (warned || wc.isDestroyed() || tab.internal || !/^https?:/i.test(tab.url)) return;
    let r = null;
    try { r = await wc.executeJavaScript(SCAM_JS, true); } catch (_) { return; }
    if (!r || (!r.password && !r.card)) return;
    const sig = scamSignals(r.host, r.https);
    if (sig.trusted) return;
    const days = await scamDomainAge(r.host);
    if (days != null && days >= 365) return;
    if (days != null) sig.signals.unshift('عمر الموقع ' + days + ' يوم بس');
    if (!sig.signals.length) return;
    warned = true;
    setBanner({
      kind: 'warn',
      version: '',
      text: 'خد بالك: ' + r.host + ' — ' + sig.signals[0] + '. متحطش باسورد أو بيانات كارت قبل ما تتأكد.',
      action: ''
    });
  };
  wc.on('did-finish-load', () => { warned = false; setTimeout(run, 1200); });
}

function makeView(internal) {
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      partition: 'persist:nyx',
      preload: internal ? INTERNAL_PRELOAD : undefined
    }
  });
  const wc = view.webContents;
  const ua = wc.getUserAgent()
    .replace(/\sElectron\/[\d.]+/i, '')
    .replace(/\sNyxBrowser\/[\d.]+/i, '')
    .replace(/\sNyx Browser\/[\d.]+/i, '')
    .replace(/\snyx-browser\/[\d.]+/i, '');
  wc.setUserAgent(ua);
  return view;
}

/* ------------------------------------------------- tab discarding (sleep) */

function memByPid() {
  const metrics = app.getAppMetrics ? app.getAppMetrics() : [];
  const byPid = new Map();
  for (const m of metrics) {
    if (m && m.pid) byPid.set(m.pid, Math.round(((m.memory && m.memory.workingSetSize) || 0) / 1024));
  }
  return byPid;
}

function tabMb(t) {
  if (!t) return 0;
  if (!t.view) return t.sleepMb || 0;
  try { return memByPid().get(t.view.webContents.getOSProcessId()) || 0; } catch (_) { return 0; }
}

const sleepAfterMs = () => Math.max(1, Number(settings.get().sleepAfterMin) || 30) * 60 * 1000;

function sleepable(t) {
  if (!t || t.sleeping || !t.view) return false;
  if (t.id === activeId) return false;
  if (t.internal) return false;
  if (!/^https?:/i.test(t.url || '')) return false;
  if (t.loading) return false;
  try {
    const wc = t.view.webContents;
    if (wc.isDestroyed()) return false;
    if (typeof wc.isCurrentlyAudible === 'function' && wc.isCurrentlyAudible()) return false;
  } catch (_) { return false; }
  return true;
}

function sleepTab(id) {
  const t = tabs.get(id);
  if (!sleepable(t)) return false;
  const wc = t.view.webContents;
  t.sleepMb = tabMb(t);
  t.sleepSaved = { url: t.url, title: t.title, favicon: t.favicon || '' };
  try { win.contentView.removeChildView(t.view); } catch (_) {}
  try { wc.close(); } catch (_) {}
  t.view = null;
  t.sleeping = true;
  t.loading = false;
  t.history = null;
  t.blocked = 0;
  t.blockedByHost = {};
  return true;
}

function wakeTab(id) {
  const t = tabs.get(id);
  if (!t || !t.sleeping) return false;
  const saved = t.sleepSaved || { url: t.url, title: t.title, favicon: t.favicon };
  const view = makeView(t.internal);
  t.view = view;
  t.history = view.webContents.navigationHistory;
  t.sleeping = false;
  t.sleepMb = 0;
  t.sleepSaved = null;
  addTabView(view);
  wireTab(t);
  wireDrmWatch(t);
  wireScamWatch(t);
  layout();
  applyBrowserIdentity(view.webContents, () => {
    if (saved && saved.url) view.webContents.loadURL(saved.url).catch(() => {});
  });
  return true;
}

function sleepIdle() {
  if (locked || !settings.get().sleepOn) return 0;
  const limit = sleepAfterMs();
  const now = Date.now();
  let n = 0;
  for (const id of order) {
    const t = tabs.get(id);
    if (!t || !t.lastActiveAt || now - t.lastActiveAt < limit) continue;
    if (sleepTab(id)) n++;
  }
  if (n) { pushState(); saveSession(); }
  return n;
}

function sleepAllNow() {
  let n = 0;
  for (const id of order) if (id !== activeId && sleepTab(id)) n++;
  pushState();
  return n;
}

function startSleepTimer() {
  if (sleepTimer) clearInterval(sleepTimer);
  sleepTimer = setInterval(sleepIdle, 60 * 1000);
  if (sleepTimer.unref) sleepTimer.unref();
}

function createTab(url, opts = {}) {
  if (!win || win.isDestroyed()) return null;
  const activate = opts.activate !== false;
  const id = ++seq;
  const internal = url == null || (typeof url === 'string' && url.startsWith('file:') && (url.includes('internal.html') || url.includes('newtab.html') || url.includes('welcome.html')));
  const view = makeView(internal);
  const wc = view.webContents;

  const tab = { id, view, title: 'تبويب جديد', url: '', favicon: '', loading: false, history: wc.navigationHistory, internal, blocked: 0, blockedByHost: {}, lastActiveAt: Date.now() };
  tabs.set(id, tab);
  order.push(id);
  addTabView(view);
  wireTab(tab);
  wireDrmWatch(tab);
  wireScamWatch(tab);

  if (activate) activeId = id;
  layout();
  const nyxLoad = () => { if (url) wc.loadURL(url); else wc.loadFile(NEWTAB); };
  applyBrowserIdentity(wc, nyxLoad);
  pushState();
  saveSession();
  if (activate) win.webContents.focus();
  return id;
}

function openInternal(page) {
  const url = internalUrl(page);
  const existing = [...tabs.values()].find((t) => t.internal && t.url === url);
  if (existing) { selectTab(existing.id); return; }
  createTab(url, { activate: true });
}

function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;
  const idx = order.indexOf(id);
  if (!tab.internal && tab.url && !tab.url.startsWith('file:')) {
    lastClosed.push({ url: tab.url, title: tab.title });
    if (lastClosed.length > 10) lastClosed.shift();
    // Keep the set the home screen offers to resume, even when this closes the last tab.
    if (resumeState && /^https?:/i.test(tab.url)) {
      const r = resumeState.get() || { tabs: [] };
      const list = [tab.url].concat((r.tabs || []).filter((u) => u !== tab.url)).slice(0, 20);
      resumeState.set({ tabs: list, at: Date.now() });
    }
  }
  if (tab.view) {
    try { win.contentView.removeChildView(tab.view); } catch (_) {}
    try { tab.view.webContents.close(); } catch (_) {}
  }
  tabs.delete(id);
  order.splice(idx, 1);
  if (activeId === id) activeId = order[Math.min(idx, order.length - 1)] || null;
  // Closing the last tab lands on the home screen, the way every other browser does.
  if (!order.length) { createTab(null, { activate: true }); return; }
  layout();
  pushState();
  saveSession();
}

const lastClosed = [];
function restoreLastClosed() {
  const item = lastClosed.pop();
  if (item) createTab(item.url, { activate: true });
}

function selectTab(id) {
  if (!tabs.has(id)) return;
  const tab = tabs.get(id);
  if (tab && tab.sleeping) wakeTab(id);
  if (tab) tab.lastActiveAt = Date.now();
  activeId = id;
  closePanel();
  layout();
  pushState();
  win.webContents.focus();
  saveSession();
}

const current = () => tabs.get(activeId);

function go(text) {
  if (/^nyx:\/{1,2}(newtab|home)\/?$/i.test(String(text || '').trim())) {
    const cur = current();
    if (cur && cur.internal && cur.view) {
      cur.view.webContents.loadFile(NEWTAB).catch(() => {});
      cur.view.webContents.focus();
      return;
    }
    createTab(null, { activate: true });
    return;
  }
  const url = normalize(text);
  if (!url) return;
  const m = url.match(/internal\.html#\/(bookmarks|history|downloads|settings|newtab|extensions)$/);
  if (m) {
    const cur = current();
    if (cur && cur.internal) { cur.view.webContents.loadURL(url).catch(() => {}); cur.view.webContents.focus(); return; }
    const blank = cur && !cur.url ? cur.id : null;
    openInternal(m[1]);
    if (blank) closeTab(blank);
    return;
  }
  const t = current();
  if (!t) { createTab(url, { activate: true }); return; }
  // An internal page (newtab/welcome/settings…) keeps its own preload and its own
  // navigation rules, so a web address typed there goes to a fresh tab. Loading it in
  // place used to leave the tab flagged internal for good, which silently turned off
  // the side panel, reading mode, the shield and save/print on that page.
  if (t.internal) {
    createTab(url, { activate: true });
    closeTab(t.id);
    return;
  }
  t.view.webContents.loadURL(url).catch(() => {});
  t.view.webContents.focus();
}
function back() { const t = current(); if (t && t.history.canGoBack()) t.history.goBack(); }
function forward() { const t = current(); if (t && t.history.canGoForward()) t.history.goForward(); }
function reload() { const t = current(); if (t) t.view.webContents.reload(); }

/* -------------------------------------------------------------- bookmarks */

function toggleBookmark() {
  const t = current();
  if (!t || !t.url || t.url.startsWith('file:')) return;
  const list = bookmarks.get();
  const i = list.findIndex((b) => b.url === t.url);
  if (i >= 0) list.splice(i, 1);
  else list.unshift({ id: 'bm' + Date.now(), url: t.url, title: t.title || t.url, ts: Date.now() });
  bookmarks.set(list);
  pushState();
  notifyInternal();
}

/* ---------------------------------------------------------------- history */

function recordHistory(tab) {
  if (!tab.url || tab.url.startsWith('file:')) return;
  const list = history.get();
  const last = list[0];
  if (last && last.url === tab.url && Date.now() - last.ts < 60000) {
    last.title = tab.title || last.title;
    last.ts = Date.now();
  } else {
    list.unshift({ url: tab.url, title: tab.title || tab.url, ts: Date.now() });
    if (list.length > 5000) list.length = 5000;
  }
  history.set(list);
  notifyInternal();
}

/* -------------------------------------------------------------- downloads */

function wireDownloads(ses) {
  ses.on('will-download', (_event, item) => {
    // Save straight into the Downloads folder, the way a browser does, instead of
    // stopping at a save dialog for every file.
    if (!item.getSavePath()) {
      const dir = app.getPath('downloads');
      const base = item.getFilename() || 'download';
      const dot = base.lastIndexOf('.');
      const stem = dot > 0 ? base.slice(0, dot) : base;
      const ext = dot > 0 ? base.slice(dot) : '';
      let target = path.join(dir, base);
      for (let i = 1; fs.existsSync(target) && i < 200; i++) target = path.join(dir, stem + ' (' + i + ')' + ext);
      item.setSavePath(target);
    }
    const rec = {
      id: 'dl' + (++dlSeq) + '-' + Date.now(),
      name: item.getFilename(),
      url: item.getURL(),
      path: '',
      total: item.getTotalBytes(),
      received: 0,
      state: 'progress',
      startedAt: Date.now()
    };
    const list = downloads.get();
    list.unshift(rec);
    if (list.length > 200) list.length = 200;
    downloads.set(list);
    notifyInternal();

    item.on('updated', (_e, state) => {
      rec.received = item.getReceivedBytes();
      rec.total = item.getTotalBytes();
      if (state === 'interrupted') rec.state = 'failed';
      downloads.save();
      notifyInternal();
    });
    item.on('done', (_e, state) => {
      rec.state = state;
      rec.path = item.getSavePath();
      rec.received = item.getReceivedBytes();
      downloads.set(downloads.get());
      notifyInternal();
    });
  });
}

/* ---------------------------------------------------------------- blocker */

function wireBlocker(ses) {
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    const s = settings.get();
    if (!s.blocker || details.resourceType === 'mainFrame') return callback({});
    const tab = tabForWebContents(details.webContentsId);
    const site = tab ? hostOf(tab.url) : '';
    if (site && s.allowlist.includes(site)) return callback({});
    const host = hostOf(details.url);
    if (!host || !blocker.isBlockedHost(host)) return callback({});
    blockedTotal++;
    if (tab) {
      tab.blocked++;
      tab.blockedByHost[host] = (tab.blockedByHost[host] || 0) + 1;
      schedulePush();
    }
    callback({ cancel: true });
  });

  ses.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (details, callback) => {
    if (settings.get().doNotTrack) {
      details.requestHeaders.DNT = '1';
      details.requestHeaders['Sec-GPC'] = '1';
    }
    callback({ requestHeaders: details.requestHeaders });
  });
}

function tabForWebContents(wcId) {
  if (!wcId) return null;
  for (const t of tabs.values()) if (t.view && t.view.webContents.id === wcId) return t;
  return null;
}

/* ------------------------------------------------------------------ panel */

function tabList() {
  const byPid = memByPid();
  const out = [];
  for (const id of order) {
    const t = tabs.get(id);
    if (!t) continue;
    let mb = t.sleeping ? t.sleepMb || 0 : 0;
    if (!t.sleeping && t.view) {
      try { mb = byPid.get(t.view.webContents.getOSProcessId()) || 0; } catch (_) {}
    }
    out.push({
      id,
      title: (t.title || t.url || 'تبويب').slice(0, 40),
      mb,
      sleeping: !!t.sleeping,
      audible: (() => { try { return !!t.view && t.view.webContents.isCurrentlyAudible(); } catch (_) { return false; } })(),
      active: id === activeId
    });
  }
  return out.sort((a, b) => (b.active - a.active) || (b.mb - a.mb));
}

function sleepStats() {
  const all = tabList();
  const live = all.filter((t) => !t.sleeping).reduce((n, t) => n + t.mb, 0);
  const saved = all.filter((t) => t.sleeping).reduce((n, t) => n + t.mb, 0);
  return { total: live, saved, sleeping: all.filter((t) => t.sleeping).length };
}

function panelState() {
  const t = current();
  const s = settings.get();
  const site = t ? hostOf(t.url) : '';
  const trackers = t && t.blockedByHost
    ? Object.keys(t.blockedByHost)
        .map((h) => ({ host: h, n: t.blockedByHost[h] }))
        .sort((a, b) => b.n - a.n)
        .slice(0, 6)
    : [];
  return {
    kind: panelKind,
    trackers,
    site,
    count: t ? t.blocked : 0,
    blockedTotal,
    blockerOn: !!s.blocker,
    blockerOnSite: !!s.blocker && !s.allowlist.includes(site),
    blockerGlobal: !!s.blocker,
    engine: s.engine,
    theme: s.theme,
    bookmarked: !!(t && bookmarks.get().some((b) => b.url === t.url)),
    listSize: blocker.size,
    video: videoState,
    profileName: settings.get().profileName || '',
    zoom: zoomPercent(),
    tabs: panelKind === 'tabs' ? tabList() : [],
    sleepOn: !!s.sleepOn,
    sleepAfterMin: Number(s.sleepAfterMin) || 30,
    sleepStats: panelKind === 'tabs' ? sleepStats() : { total: 0, saved: 0, sleeping: 0 },
    mode: s.mode || 'pro',
    lockOn: lockIsOn(),
    chromeProfiles: panelKind === 'import' ? ChromeImport.profiles() : []
  };
}

function sendPanelData() {
  if (!panel) return;
  let st = null;
  try { st = panelState(); } catch (e) { console.log('[panel:state:err]', e && e.stack); return; }
  panel.webContents.send('panel:data', st);
}

let panelOpenedAt = 0;

// Child views paint in order. Tab views go in at index 0 (bottom); the panel is
// appended when it is first opened, so it stays above every tab without being
// removed and re-added (which leaves it painting nothing on this Electron build).
function addTabView(view) {
  win.contentView.addChildView(view, 0);
}

function openPanel(kind, anchor) {
  if (!win || win.isDestroyed()) return;
  if (panelKind === kind && panel) { closePanel(); return; }
  panelOpenedAt = Date.now();
  panelKind = kind;
  if (anchor && anchor.w) panelAnchor = anchor;
  if (!panel) {
    panel = new WebContentsView({
      webPreferences: { preload: PANEL_PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    panel.webContents.on('did-finish-load', sendPanelData);
    hookKeys(panel.webContents);
  }
  const w = 300;
  const trackerCount = (() => { const t0 = current(); return t0 && t0.blockedByHost ? Object.keys(t0.blockedByHost).length : 0; })();
  const h = kind === 'menu' ? 490
    : kind === 'profile' ? 300
    : kind === 'video' ? (videoState.status === 'ready' ? 210 : 112)
    : kind === 'tabs' ? 430
    : kind === 'import' ? 430
    : kind === 'shield' ? Math.min(560, 260 + Math.min(trackerCount, 6) * 44)
    : 250;
  const [ww, wh] = win.getContentSize();
  let x = Math.max(8, ww - w - 12);
  let y = kind === 'menu' ? chromeHeight() + 2 : chromeHeight() - 6;
  if (panelAnchor && (kind === 'menu' || kind === 'profile')) {
    x = Math.round(panelAnchor.x + panelAnchor.w - w);
    y = Math.round(panelAnchor.y + panelAnchor.h + 6);
    x = Math.max(8, Math.min(x, ww - w - 8));
    y = Math.max(4, Math.min(y, wh - h - 4));
  }
  panel.setBounds({ x, y, width: w, height: h });
  panel.setVisible(true);
  panel.webContents.loadFile(path.join(UI, 'panel.html'));
  if (kind === 'menu') panel.webContents.focus();
  if (!win.contentView.children.includes(panel)) win.contentView.addChildView(panel);
}

function closePanel() {
  if (!panel) return;
  const wasOpen = panelKind !== null;
  panel.setVisible(false);
  panelKind = null;
  if (wasOpen) {
    const t = current();
    if (t) t.view.webContents.focus();
    else if (win && !win.isDestroyed()) win.webContents.focus();
  }
}

/* ------------------------------------------------------------- side panel */

function aiInfo() {
  const s = settings.get();
  let host = '';
  try { host = new URL(s.aiEndpoint).host; } catch (_) {}
  return {
    endpoint: s.aiEndpoint || '',
    model: s.aiModel || '',
    language: s.aiLanguage || 'العربية',
    host,
    keyStored: !!(secure && secure.get('aiKey')),
    sessionKey: !!sessionKey,
    nyxKeyStored: !!nyxKey(),
    encrypted: !!(secure && secure.available())
  };
}

function sideSnapshot() {
  const t = current();
  return {
    open: sideOpen,
    site: t ? hostOf(t.url) : '',
    title: t ? (t.title || '') : '',
    status: sideState.status,
    mode: sideState.mode,
    result: sideState.result,
    error: sideState.error,
    meta: sideState.meta,
    pending: !!sideState.pending,
    preview: sideState.pending ? sideState.pending.text.slice(0, 700) : '',
    ai: aiInfo(),
    chat: chatSnapshot()
  };
}

function pushSide() {
  if (side && sideLoaded && sideOpen) side.webContents.send('side:page', sideSnapshot());
}

function openSide() {
  if (!win || win.isDestroyed()) return;
  if (!side) {
    side = new WebContentsView({
      webPreferences: { preload: SIDE_PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    win.contentView.addChildView(side);
    side.webContents.on('did-finish-load', () => { sideLoaded = true; pushSide(); });
    hookKeys(side.webContents);
  }
  sideOpen = true;
  if (!sideLoaded) side.webContents.loadFile(path.join(UI, 'side.html'));
  layout();
  win.contentView.addChildView(side);
  pushState();
  pushSide();
  if (nyxKey() && nyxChat.balance == null) setTimeout(() => { nyxBalance(); }, 400);
}

function closeSide() {
  if (!sideOpen) return;
  sideOpen = false;
  sideState = { status: 'idle', mode: '', result: '', error: '', meta: null, pending: null };
  layout();
  pushState();
  const t = current();
  if (t) t.view.webContents.focus();
}

function toggleSide() { sideOpen ? closeSide() : openSide(); }

const SIDE_MAX = 24000;
/* conservative page-text cap for the assistant until the nyx input limit is measured */
const ASSIST_MAX = 8000;

function sideFail(mode, message) {
  sideState = { status: 'error', mode, result: '', error: message, meta: null, pending: null };
  pushSide();
}

async function sidePrepare(mode) {
  const t = current();
  if (!t || !t.url || t.internal || t.url.startsWith('file:')) {
    return sideFail(mode, 'اللوحة بتشتغل على صفحات الويب. افتح صفحة عادية وجرب تاني.');
  }
  // Pick the block that actually holds the article, not the first <main> on the page:
  // news sites often put a scores/nav widget there, and summarising that is worse than failing.
  const js = [
    '(() => {',
    '  const clean = (t) => String(t || "").replace(/\\u00a0/g, " ").replace(/[ \\t]+/g, " ").replace(/\\n{3,}/g, "\\n\\n").trim();',
    '  const drop = (root) => {',
    '    const clone = root.cloneNode(true);',
    '    clone.querySelectorAll("nav, aside, header, footer, script, style, noscript, form, iframe").forEach((n) => n.remove());',
    '    return clone;',
    '  };',
    '  const cands = [];',
    '  const push = (el, weight) => { if (el && el.nodeType === 1) cands.push({ el, weight }); };',
    '  document.querySelectorAll("article").forEach((e) => push(e, 3));',
    '  document.querySelectorAll("[itemprop=articleBody], .article-body, .articleBody, .post-content, .entry-content, .story-body").forEach((e) => push(e, 3));',
    '  document.querySelectorAll("main, [role=main]").forEach((e) => push(e, 1));',
    '  push(document.body, 0);',
    '  const title = clean(document.title);',
    '  const tw = title.split(/[\\s\\-\\|:،]+/).filter((w) => w.length > 3).slice(0, 4);',
    '  let best = null;',
    '  for (const c of cands) {',
    '    const text = clean(drop(c.el).innerText);',
    '    if (text.length < 200) continue;',
    '    const hits = tw.filter((w) => text.includes(w)).length;',
    '    const score = Math.min(text.length, 20000) / 100 + hits * 400 + c.weight * 300;',
    '    if (!best || score > best.score) best = { text, score, hits, len: text.length };',
    '  }',
    '  if (!best) return { title, url: location.href, text: "", hits: 0 };',
    '  return { title, url: location.href, text: best.text, hits: best.hits, words: tw.length, len: best.len };',
    '})()'
  ].join(' ');
  let r = null;
  try { r = await t.view.webContents.executeJavaScript(js, true); } catch (_) { r = null; }
  if (!r || !r.text || !r.text.trim()) {
    return sideFail(mode, 'مقدرتش أطلع نص من الصفحة دي. يمكن الصفحة لسه بتحمل أو محتواها مش نص.');
  }
  const full = r.text;
  // If the text does not look like the page the person is reading, say so instead of
  // summarising something else. Too short, or the title's words are nowhere in it.
  if (!full || full.length < 400) {
    logExtract(r.url || t.url, r.title, full, 'too-short');
    return sideFail(mode, 'مقدرتش أقرا الصفحة دي. يمكن لسه بتحمل أو المحتوى مش نص. جرّب تاني بعد لحظة.');
  }
  if (r.words >= 2 && !r.hits) {
    logExtract(r.url || t.url, r.title, full, 'title-mismatch');
    return sideFail(mode, 'النص اللي لقيته في الصفحة مش هو المقال اللي قدامك. مقدرتش أقراها بأمان، فمش هخمّن.');
  }
  logExtract(r.url || t.url, r.title, full, 'ok');
  const text = full.slice(0, SIDE_MAX);
  sideState = {
    status: 'preview',
    mode,
    result: '',
    error: '',
    meta: {
      chars: text.length,
      truncated: full.length > SIDE_MAX,
      host: hostOf(r.url) || hostOf(t.url),
      title: r.title || hostOf(r.url) || 'صفحة'
    },
    pending: { text, title: r.title, url: r.url, excerpt: text.slice(0, 280) }
  };
  pushSide();
}

/* The assistant can run on nyx's own backend with the same key the chat panel uses,
   so a page summary is spent from his existing credits. The instruction has to travel
   inside the message: the endpoint takes { message, lang, history } and has no system role. */
function logExtract(url, title, text, verdict) {
  try {
    const dir = app.getPath('userData');
    fs.appendFileSync(path.join(dir, 'nyx-extract.log'),
      new Date().toISOString() + ' ' + verdict + ' len=' + String(text || '').length + ' url=' + (url || '') + '\nTITLE: ' + (title || '') + '\n---\n' + String(text || '').slice(0, 4000) + '\n===\n');
  } catch (_) {}
}

function logNyxFailure(where, status, code, chars) {
  try {
    const dir = app.getPath('userData');
    fs.appendFileSync(path.join(dir, 'nyx-errors.log'),
      new Date().toISOString() + ' ' + where + ' status=' + status + ' code=' + code + ' chars=' + chars + '\n');
  } catch (_) {}
}

async function sideSendNyx(p, key) {
  const mode = sideState.mode;
  const lang = settings.get().aiLanguage || 'العربية';
  const text = String(p.text || '').slice(0, ASSIST_MAX);
  const ask = mode === 'translate'
    ? 'ترجم النص اللي بعد السطر ده لل' + lang + ' المصرية. حافظ على المعنى والمصطلحات، وماتضيفش كلام من عندك. رجّع الترجمة بس.\n\n'
    : 'لخص النص اللي بعد السطر ده في ٥ نقاط قصيرة بالمصري. حافظ على الأرقام والأسماء زي ما هي، وماتضيفش معلومات مش موجودة.\n\n';
  sideState = { status: 'loading', mode, result: '', error: '', meta: sideState.meta, pending: p };
  pushSide();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const res = await fetch(NYX_BASE + '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ message: ask + text, lang: 'ar', history: [] }),
      signal: controller.signal
    });
    const raw = await res.text();
    let j = {};
    try { j = JSON.parse(raw); } catch (_) {}
    if (!res.ok || (j && j.ok === false)) {
      const code = String((j && j.error) || '');
      logNyxFailure('side:' + mode, res.status, code, text.length);
      // A page that is too long or too repetitive makes the model answer with nothing.
      // Halving the text usually gets a real summary, so try once before giving up.
      if (/EMPTY_REPLY|UPSTREAM|TIMEOUT/i.test(code) || res.status >= 500) {
        const shorter = text.slice(0, Math.max(1200, Math.floor(text.length / 2)));
        if (shorter.length < text.length) {
          const r2 = await fetch(NYX_BASE + '/api/chat', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
            body: JSON.stringify({ message: ask + shorter, lang: 'ar', history: [] }),
            signal: controller.signal
          });
          const raw2 = await r2.text();
          let j2 = {};
          try { j2 = JSON.parse(raw2); } catch (_) {}
          if (r2.ok && !(j2 && j2.ok === false)) {
            const rep2 = j2.reply != null ? String(j2.reply) : '';
            if (rep2.trim()) {
              const c2 = Number(j2.creditsCharged);
              const b2 = j2.creditsBalance != null ? Number(j2.creditsBalance) : null;
              if (b2 != null) { nyxChat.balance = b2; saveChat(); }
              sideState = {
                status: 'done', mode, result: rep2.trim(), error: '',
                meta: Object.assign({}, sideState.meta, { via: 'nyx', cost: Number.isFinite(c2) ? c2 : null, balance: b2, shortened: true, excerpt: (p && p.excerpt) || '' }),
                pending: null
              };
              return;
            }
          }
          logNyxFailure('side:' + mode + ':retry', r2.status, String((j2 && j2.error) || ''), shorter.length);
          throw new Error(nyxErrText(r2.status, j2 && j2.error));
        }
      }
      throw new Error(nyxErrText(res.status, code));
    }
    const reply = j.reply != null ? String(j.reply) : (j.message != null ? String(j.message) : '');
    if (!reply.trim()) throw new Error('رد فاضي من nyx.');
    const cost = Number(j.creditsCharged);
    const bal = j.creditsBalance != null ? Number(j.creditsBalance) : null;
    if (Number.isFinite(cost) || bal != null) {
      nyxChat.balance = bal != null ? bal : nyxChat.balance;
      saveChat();
    }
    sideState = {
      status: 'done', mode, result: reply.trim(), error: '',
      meta: Object.assign({}, sideState.meta, { via: 'nyx', cost: Number.isFinite(cost) ? cost : null, balance: bal, excerpt: (p && p.excerpt) || '' }),
      pending: null
    };
  } catch (err) {
    const msg = err && err.name === 'AbortError'
      ? 'الطلب خد أكتر من ٩٠ ثانية واتلغى.'
      : (err && err.message) || 'حصل خطأ مش معروف';
    sideState = { status: 'error', mode, result: '', error: msg, meta: sideState.meta, pending: p };
  } finally {
    clearTimeout(timer);
    pushSide();
  }
}

async function sideSend() {
  const p = sideState.pending;
  const s = settings.get();
  const nk = nyxKey();
  const key = (secure && secure.get('aiKey')) || sessionKey;
  if (!p) return;
  if (nk) return sideSendNyx(p, nk);
  if (!key) return sideFail(sideState.mode, 'مفيش مفتاح محفوظ. افتح الإعدادات وحط مفتاح المزوّد.');
  const base = String(s.aiEndpoint || '').replace(/\/+$/, '');
  if (!/^https:\/\//i.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(base)) {
    return sideFail(sideState.mode, 'رابط المزوّد لازم يكون https (أو http على localhost لموديل شغال عندك).');
  }
  sideState = { status: 'loading', mode: sideState.mode, result: '', error: '', meta: sideState.meta, pending: p };
  pushSide();
  const sys = sideState.mode === 'translate'
    ? 'انت مترجم محترف. ترجم النص اللي هيوصلك لل' + (s.aiLanguage || 'العربية') + ' المصرية. حافظ على المعنى والمصطلحات التقنية، وماتضيفش كلام من عندك. رجّع الترجمة بس.'
    : 'انت بتلخص صفحات ويب. لخص النص اللي هيوصلك في نقاط قصيرة بالمصري. حافظ على الأرقام والأسماء والمصادر زي ما هي، وماتضيفش معلومات مش موجودة في النص.';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const res = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: s.aiModel,
        temperature: 0.2,
        messages: [{ role: 'system', content: sys }, { role: 'user', content: p.text }]
      }),
      signal: controller.signal
    });
    const raw = await res.text();
    if (!res.ok) throw new Error('المزوّد رد بـ HTTP ' + res.status + ': ' + raw.slice(0, 160));
    const j = JSON.parse(raw);
    const out = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!out || !String(out).trim()) throw new Error('رد فاضي من المزوّد.');
    sideState = { status: 'done', mode: sideState.mode, result: String(out).trim(), error: '', meta: sideState.meta, pending: null };
  } catch (err) {
    const msg = err && err.name === 'AbortError'
      ? 'الطلب خد أكتر من ٩٠ ثانية واتلغى.'
      : (err && err.message) || 'حصل خطأ مش معروف';
    sideState = { status: 'error', mode: sideState.mode, result: '', error: msg, meta: sideState.meta, pending: p };
  } finally {
    clearTimeout(timer);
    pushSide();
  }
}

function setAiKey(value) {
  if (!secure) return { ok: false, reason: 'unavailable' };
  if (!secure.available()) return { ok: false, reason: 'no-encryption' };
  secure.set('aiKey', String(value || '').trim());
  notifyInternal();
  pushSide();
  return { ok: true, stored: !!secure.get('aiKey') };
}

/* ------------------------------------------------------------- video dl */

const VIDEO_JS = [
  '(() => {',
  '  const out = [];',
  '  const push = (u) => { if (!u) return; try { const a = new URL(u, location.href); if (!/^https?:$/.test(a.protocol)) return; if (!out.some((x) => x.url === a.href)) out.push({ url: a.href }); } catch (_) {} };',
  '  for (const v of document.querySelectorAll("video")) {',
  '    if (v.currentSrc) push(v.currentSrc);',
  '    for (const s of v.querySelectorAll("source")) push(s.src);',
  '  }',
  '  for (const a of document.querySelectorAll("a[href]")) {',
  '    const h = a.getAttribute("href") || "";',
  '    if (/\\.(mp4|webm|m4v|mov)(\\?|#|$)/i.test(h)) push(a.href);',
  '  }',
  '  const blobVideo = [...document.querySelectorAll("video")].some((v) => v.currentSrc && /^blob:/i.test(v.currentSrc));',
  '  return { items: out.slice(0, 5), blobVideo };',
  '})()'
].join('\n');

let videoState = { status: 'none', items: [], drm: false };

async function videoProbe() {
  const t = current();
  if (!t || !t.url || t.internal || t.url.startsWith('file:')) {
    videoState = { status: 'none', items: [], drm: false };
    return videoState;
  }
  let r = null;
  try { r = await t.view.webContents.executeJavaScript(VIDEO_JS, true); } catch (_) { r = null; }
  const items = (r && Array.isArray(r.items)) ? r.items : [];
  videoState = { status: items.length ? 'ready' : 'none', items, drm: !!(r && r.blobVideo) };
  return videoState;
}

function videoDownload(url) {
  const t = current();
  if (!t || !url || !/^https?:/i.test(url)) return { ok: false };
  closePanel();
  t.view.webContents.downloadURL(url);
  return { ok: true };
}

/* ------------------------------------------------------------- nyx chat */

const NYX_BASE = process.env.NYX_API_BASE || 'https://nyx-app.ai.studio';
const CHAT_KEEP = 60;
let chatStore = null;
let nyxChat = { messages: [], balance: null, lastCost: null, busy: false, error: '', keyNeeded: false };

let nyxSessionKey = '';
function nyxKey() { return (secure && secure.get('nyxKey')) || nyxSessionKey || ''; }

function loadChat() {
  if (!chatStore) return;
  const j = chatStore.get() || {};
  nyxChat.messages = Array.isArray(j.messages) ? j.messages.slice(-CHAT_KEEP) : [];
  nyxChat.balance = typeof j.balance === 'number' ? j.balance : null;
}

function saveChat() {
  if (!chatStore) return;
  chatStore.set({
    messages: nyxChat.messages.slice(-CHAT_KEEP),
    balance: typeof nyxChat.balance === 'number' ? nyxChat.balance : null
  });
}

function nyxErrText(status, code) {
  const c = String(code || '').toUpperCase();
  const tail = ' [' + (status || '?') + (c ? ' ' + c : '') + ']';
  if (/EMPTY_REPLY/.test(c)) return 'الصفحة طويلة أو مليانة تكرار على رد واحد. جرّب تلخص جزء منها أو ابعت سؤالك في الشات.' + tail;
  if (/INSUFFICIENT_CREDITS|NO_CREDITS|QUOTA/.test(c) || status === 402) return 'الرصيد خلص. اشحن من حسابك في nyx وجرب تاني.' + tail;
  if (/MODEL_NOT_CONFIGURED|NO_MODEL|MODEL_MISSING/.test(c)) return 'موديل nyx مش متظبط على السيرفر. ده من ناحية الخدمة مش منك، وبلغنا.' + tail;
  if (/UPSTREAM|PROVIDER_ERROR|TIMEOUT/.test(c)) return 'الموديل اللي ورا nyx ماردّش. جرّب تاني بعد لحظة.' + tail;
  if (/AUTH|UNAUTHORIZED|INVALID_KEY|INVALID_API_KEY|KEY/.test(c) || status === 401 || status === 403) {
    return 'المفتاح مرفوض. اتأكد إنه صح وإنه لسه شغال من صفحة nyx.' + tail;
  }
  if (/RATE|LIMIT|BUSY|MODEL_BUSY/.test(c) || status === 429) return 'الطلبات كتير دلوقتي. استنى دقيقة وجرب تاني.' + tail;
  if (status === 404) return 'الخدمة مش لاقية الطلب ده. جرّب تحديث المتصفح.' + tail;
  if (status === 413) return 'النص اللي اتبعت كبير على السيرفر. جرّب تلخص جزء أصغر من الصفحة.' + tail;
  if (status >= 500) return 'خدمة nyx ردت بخطأ في السيرفر. جرّب تاني، ولو كرر نفسه ابعتلنا الكود اللي بين القوسين.' + tail;
  return 'nyx رد بخطأ' + tail + '.';
}

async function nyxBalance() {
  const key = nyxKey();
  if (!key) return { ok: false, reason: 'no-key' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(NYX_BASE + '/api/account', {
      headers: { authorization: 'Bearer ' + key },
      signal: controller.signal
    });
    const raw = await res.text();
    let j = {};
    try { j = JSON.parse(raw); } catch (_) {}
    if (!res.ok) return { ok: false, status: res.status, code: j.error || '', message: nyxErrText(res.status, j.error) };
    const acc = (j && j.account) || {};
    const pick = [j.creditsBalance, j.balance, j.credits, acc.creditsBalance, acc.balance, acc.credits];
    let bal = null;
    for (const v of pick) if (typeof v === 'number' && Number.isFinite(v)) { bal = v; break; }
    nyxChat.balance = bal;
    if (bal != null) saveChat();
    pushSide();
    return { ok: true, balance: bal, raw: bal == null ? Object.keys(j).slice(0, 8) : undefined };
  } catch (e) {
    const msg = e && e.name === 'AbortError'
      ? 'الطلب خد وقت طويل واتلغى.'
      : 'مش قادر أوصل لـ nyx دلوقتي. اتأكد من النت.';
    return { ok: false, reason: 'network', message: msg };
  } finally { clearTimeout(timer); }
}

async function nyxChatSend(text) {
  const msg = String(text || '').trim();
  if (!msg || nyxChat.busy) return;
  const key = nyxKey();
  if (!key) {
    nyxChat.error = 'مفيش مفتاح nyx محفوظ. حطّه من الإعدادات الأول.';
    nyxChat.keyNeeded = true;
    pushSide();
    return;
  }
  const history = nyxChat.messages
    .filter((m) => m && m.text && (m.role === 'user' || m.role === 'model'))
    .slice(-8)
    .map((m) => ({ role: m.role === 'user' ? 'user' : 'model', text: String(m.text).slice(0, 4000) }));
  nyxChat.messages.push({ role: 'user', text: msg, ts: Date.now() });
  nyxChat.busy = true;
  nyxChat.error = '';
  nyxChat.keyNeeded = false;
  saveChat();
  pushSide();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const res = await fetch(NYX_BASE + '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ message: msg, lang: 'ar', history }),
      signal: controller.signal
    });
    const raw = await res.text();
    let j = {};
    try { j = JSON.parse(raw); } catch (_) {}
    if (!res.ok || (j && j.ok === false)) {
      nyxChat.error = nyxErrText(res.status, j && j.error);
      if (res.status === 401 || res.status === 403 || /AUTH|UNAUTHORIZED/i.test(String((j && j.error) || ''))) nyxChat.keyNeeded = true;
      nyxChat.messages = nyxChat.messages.filter((m, i) => !(i === nyxChat.messages.length - 1 && m.role === 'user' && m.text === msg && !m.sent));
      nyxChat.messages.push({ role: 'user', text: msg, ts: Date.now(), unsent: true });
    } else {
      const reply = j.reply != null ? String(j.reply) : (j.message != null ? String(j.message) : '');
      const cost = Number(j.creditsCharged);
      const bal = j.creditsBalance != null ? Number(j.creditsBalance) : null;
      nyxChat.messages.push({
        role: 'model',
        text: reply,
        ts: Date.now(),
        cost: Number.isFinite(cost) ? cost : null
      });
      nyxChat.lastCost = Number.isFinite(cost) ? cost : null;
      if (bal != null && Number.isFinite(bal)) nyxChat.balance = bal;
      saveChat();
    }
  } catch (e) {
    nyxChat.error = e && e.name === 'AbortError'
      ? 'الطلب خد أكتر من ٩٠ ثانية واتلغى.'
      : 'مش قادر أوصل لـ nyx دلوقتي. اتأكد من النت وجرب تاني.';
  } finally {
    clearTimeout(timer);
    nyxChat.busy = false;
    pushSide();
    saveChat();
  }
}

function chatSnapshot() {
  return {
    messages: nyxChat.messages.slice(-40),
    balance: nyxChat.balance,
    lastCost: nyxChat.lastCost,
    busy: nyxChat.busy,
    error: nyxChat.error,
    keyNeeded: nyxChat.keyNeeded,
    hasKey: !!nyxKey(),
    encrypted: !!(secure && secure.available())
  };
}

function setNyxKey(value) {
  const v = String(value || '').trim();
  if (!secure) return { ok: false, reason: 'unavailable' };
  if (!secure.available()) {
    nyxSessionKey = v;
    nyxChat.keyNeeded = false;
    if (!v) { nyxChat.balance = null; nyxChat.error = ''; }
    pushSide();
    return { ok: true, stored: !!v, session: true };
  }
  secure.set('nyxKey', v);
  nyxChat.keyNeeded = false;
  if (!secure.get('nyxKey')) { nyxChat.balance = null; nyxChat.error = ''; }
  pushSide();
  notifyInternal();
  return { ok: true, stored: !!secure.get('nyxKey') };
}

/* ----------------------------------------------------------- extensions */

const PERM_LABELS = {
  'page-content': 'يقرا محتوى الصفحات اللي بتفتحها',
  'tabs': 'يشوف التبويبات المفتوحة',
  'storage': 'يخزّن بيانات خاصة بيه على جهازك',
  'downloads': 'يحفظ ملفات في التنزيلات',
  'capture': 'ياخد لقطة من الصفحة',
  'network': 'يتصل بالإنترنت'
};

function permLines(perms) {
  return (perms || []).map((p) => PERM_LABELS[p] || p);
}

function extList() {
  const rows = extensions ? extensions.get() : [];
  return rows.map((e) => ({
    id: e.id,
    name: e.name || e.path,
    version: e.version || '',
    path: e.path,
    enabled: !!e.enabled,
    error: extErrors[e.id] || '',
    kind: e.kind || 'chromium',
    sha256: e.sha256 || '',
    description: e.description || '',
    action: e.action || 'none',
    permissions: e.permissions || [],
    pinned: (settings.get().pinnedExts || []).includes(e.id)
  }));
}

async function loadOneExtension(rec) {
  try {
    const loaded = await session.fromPartition('persist:nyx').loadExtension(rec.path, { allowFileAccess: true });
    rec.name = loaded.name || rec.name;
    rec.version = loaded.version || rec.version;
    rec.id = loaded.id || rec.id;
    delete extErrors[rec.id];
    return true;
  } catch (err) {
    extErrors[rec.id] = (err && err.message) || 'فشل التحميل';
    return false;
  }
}

function libraryList() {
  const dir = path.join(__dirname, 'data', 'extensions');
  const rows = extensions ? extensions.get() : [];
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.nyxext')); } catch (_) { files = []; }
  const out = [];
  for (const f of files) {
    const file = path.join(dir, f);
    try {
      const pkg = NyxPackage.read(file);
      out.push({
        file,
        sha256: pkg.sha256,
        id: pkg.manifest.id,
        name: pkg.manifest.name,
        version: pkg.manifest.version,
        description: pkg.manifest.description,
        action: pkg.manifest.action,
        permissionText: permLines(pkg.manifest.permissions),
        installed: rows.some((r) => r.id === pkg.manifest.id)
      });
    } catch (_) {}
  }
  return out;
}

async function restoreExtensions() {
  if (!extensions) return;
  const rows = extensions.get();
  let changed = false;
  for (const rec of rows) {
    if (!rec.enabled) continue;
    const ok = await loadOneExtension(rec);
    if (!ok) changed = true;
  }
  if (changed) extensions.set(rows);
  notifyInternal();
}

function inspectExtensionDir(dir) {
  try {
    const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const perms = [].concat(mf.permissions || [], mf.host_permissions || []);
    return {
      ok: true,
      kind: 'chromium',
      name: mf.name || path.basename(dir),
      version: mf.version || '',
      permissions: perms,
      permissionText: permLines(perms),
      manifestVersion: mf.manifest_version || 0
    };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'مفيش manifest.json في الفولدر' };
  }
}

function inspectNyxPackage(file) {
  try {
    const pkg = NyxPackage.read(file);
    return {
      ok: true,
      kind: 'nyx',
      name: pkg.manifest.name,
      version: pkg.manifest.version,
      description: pkg.manifest.description,
      permissions: pkg.manifest.permissions,
      permissionText: permLines(pkg.manifest.permissions),
      sha256: pkg.sha256,
      file
    };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'حزمة غير صالحة' };
  }
}

async function installNyxPackage(file, expectedSha) {
  const pkg = NyxPackage.read(file);
  if (expectedSha && expectedSha !== pkg.sha256) {
    return { ok: false, error: 'البصمة مش مطابقة. الملف اتغيّر بعد ما اتقرا.' };
  }
  const dir = path.join(app.getPath('userData'), 'nyx-ext', pkg.manifest.id);
  NyxPackage.unpack(pkg, dir);
  const rows = extensions.get();
  const existing = rows.find((r) => r.id === pkg.manifest.id && r.kind === 'nyx');
  const rec = {
    id: pkg.manifest.id,
    kind: 'nyx',
    name: pkg.manifest.name,
    version: pkg.manifest.version,
    description: pkg.manifest.description,
    action: pkg.manifest.action,
    permissions: pkg.manifest.permissions,
    sha256: pkg.sha256,
    path: dir,
    enabled: true
  };
  if (existing) Object.assign(existing, rec);
  else rows.push(rec);
  extensions.set(rows);
  notifyInternal();
  return { ok: true, id: rec.id, updated: !!existing, version: rec.version };
}


/* ------------------------------------------------------- reading & dark */

const READ_CSS = [
  '*{box-sizing:border-box}',
  'html,body{margin:0;padding:0;background:#0f0f13;color:#e7e7ee}',
  'body{font-family:Inter,"Segoe UI","Noto Sans Arabic",system-ui,sans-serif;font-size:18px;line-height:1.85}',
  '#nyx-read{max-width:720px;margin:0 auto;padding:28px 22px 80px}',
  '.nyx-bar{display:flex;align-items:center;gap:10px;margin-bottom:34px;padding-bottom:14px;border-bottom:1px solid rgba(255,255,255,.09);font-size:12.5px;color:#8b8b96}',
  '.nyx-bar .mark{font-weight:700;color:#e9e9ef;letter-spacing:-.02em}',
  '.nyx-bar .mark i{display:inline-block;width:5px;height:5px;border-radius:50%;background:#e5484d;margin-inline-start:2px}',
  '.nyx-bar .hint{margin-inline-start:auto}',
  '.nyx-bar button{border:1px solid rgba(255,255,255,.16);background:transparent;color:#e9e9ef;font:inherit;padding:4px 12px;border-radius:999px;cursor:pointer}',
  '.nyx-bar button:hover{background:rgba(255,255,255,.08)}',
  'h1.nyx-title{font-size:30px;line-height:1.35;letter-spacing:-.02em;margin:0 0 22px;font-weight:700}',
  '.nyx-body p{margin:0 0 1.15em}',
  '.nyx-body h2,.nyx-body h3{line-height:1.4;margin:1.8em 0 .7em;letter-spacing:-.01em}',
  '.nyx-body img,.nyx-body video{max-width:100%;height:auto;border-radius:10px;margin:1em 0}',
  '.nyx-body a{color:#ff8a8d;text-decoration:none;border-bottom:1px solid rgba(255,138,141,.35)}',
  '.nyx-body blockquote{margin:1.2em 0;padding-inline-start:16px;border-inline-start:3px solid rgba(229,72,77,.5);color:#b9b9c4}',
  '.nyx-body pre,.nyx-body code{background:#1b1b22;border-radius:8px;font-size:14px}',
  '.nyx-body pre{padding:12px 14px;overflow:auto}',
  '.nyx-body figure{margin:1.4em 0}',
  '.nyx-body figcaption{font-size:13px;color:#8b8b96}',
  '.nyx-body ul,.nyx-body ol{padding-inline-start:1.4em}',
  '.nyx-body li{margin:.35em 0}'
].join('');

const READ_JS = [
  '(() => {',
  '  const linkDensity = (el) => { const total = (el.innerText || "").length || 1; let l = 0; for (const a of el.querySelectorAll("a")) l += (a.innerText || "").length; return Math.min(0.9, l / total); };',
  '  const score = (el) => {',
  '    if (!el) return -1;',
  '    const ps = el.querySelectorAll("p");',
  '    if (ps.length < 2) return -1;',
  '    let n = 0; for (const p of ps) n += (p.innerText || "").trim().length;',
  '    return n * (1 - linkDensity(el));',
  '  };',
  '  const sels = ["#mw-content-text", "article", "main", "[role=main]", ".post, .article, .entry-content, .story-body, #content, .content"];',
  '  let best = null, bestScore = 0;',
  '  for (const sel of sels) { for (const c of document.querySelectorAll(sel)) { const s = score(c); if (s > bestScore) { bestScore = s; best = c; } } }',
  '  if (!best) { const b = score(document.body); if (b > 0) { best = document.body; bestScore = b; } }',
  '  if (!best || bestScore < 350) return { ok: false, error: "الصفحة دي مفيهاش مقال يتقري. وضع القراءة بيشتغل على صفحات المقالات." };',
  '  const clone = best.cloneNode(true);',
  '  for (const bad of clone.querySelectorAll("script,style,noscript,iframe,form,button,aside,nav,footer,input,select,textarea,.navbox,.infobox,.sidebar,.mw-editsection,.toc")) bad.remove();',
  '  const text = (clone.innerText || "").trim();',
  '  if (text.length < 350) return { ok: false, error: "النص قليل أوي على وضع القراءة." };',
  '  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");',
  '  let title = "";',
  '  const h1 = clone.querySelector("h1") || document.querySelector("h1");',
  '  if (h1) title = (h1.innerText || "").trim();',
  '  if (!title) title = (document.title || "").trim();',
  '  const own = clone.querySelector("h1"); if (own) own.remove();',
  '  const dir = getComputedStyle(document.body).direction || "ltr";',
  '  const body = clone.innerHTML;',
  '  for (const n of document.querySelectorAll("link[rel=stylesheet],style")) n.remove();',
  '  document.body.replaceChildren();',
  '  document.title = title;',
  '  document.body.setAttribute("dir", dir);',
  '  const wrap = document.createElement("div"); wrap.id = "nyx-read";',
  '  wrap.innerHTML = \'<div class="nyx-bar"><span class="mark">nyx<i></i></span><span class="hint">وضع القراءة · Esc للخروج</span><button id="nyx-exit">خروج</button></div>\' +',
  '    \'<h1 class="nyx-title">\' + esc(title) + \'</h1><div class="nyx-body">\' + body + "</div>";',
  '  document.body.appendChild(wrap);',
  '  const exit = () => { location.reload(); };',
  '  document.getElementById("nyx-exit").addEventListener("click", exit);',
  '  document.addEventListener("keydown", (e) => { if (e.key === "Escape") exit(); });',
  '  const S = (el, css) => { if (el) el.style.cssText += ";" + css; };',
  '  S(document.documentElement, "background:#0f0f13!important;color:#e7e7ee");',
  '  S(document.body, "background:#0f0f13!important;color:#e7e7ee;margin:0;padding:0;font-family:Inter,Segoe UI,system-ui,sans-serif;font-size:18px;line-height:1.85");',
  '  S(wrap, "max-width:720px;margin:0 auto;padding:28px 22px 80px;color:#e7e7ee");',
  '  S(wrap.querySelector(".nyx-bar"), "display:flex;align-items:center;gap:10px;margin:0 0 34px;padding-bottom:14px;border-bottom:1px solid rgba(255,255,255,.09);font-size:12.5px;color:#8b8b96");',
  '  S(wrap.querySelector(".nyx-title"), "font-size:30px;line-height:1.35;margin:0 0 22px;font-weight:700;color:#e9e9ef");',
  '  S(wrap.querySelector(".nyx-body"), "color:#e7e7ee");',
  '  const st2 = document.createElement("style");',
  '  st2.textContent = "html,body{background:#0f0f13!important;color:#e7e7ee!important}#nyx-read a{color:#ff8a8d!important}#nyx-read img{max-width:100%;height:auto;border-radius:10px}#nyx-read p{margin:0 0 1.15em}#nyx-read h2,#nyx-read h3{line-height:1.4;margin:1.8em 0 .7em;color:#e9e9ef}";',
  '  (document.head || document.documentElement).appendChild(st2);',
  '  window.scrollTo(0, 0);',
  '  return { ok: true, chars: text.length, title };',
  '})()'
].join('\n');

async function toggleReadingMode() {
  const t = current();
  if (!t || !t.url || t.internal || t.url.startsWith('file:')) {
    return { ok: false, error: 'وضع القراءة بيشتغل على صفحات الويب.' };
  }
  if (t.reading) { t.reading = false; t.view.webContents.reload(); return { ok: true, reading: false }; }
  let res = null;
  try {
    res = await t.view.webContents.executeJavaScript(READ_JS, true);
    if (res && res.ok) {
      try { if (t.darkKey) { await t.view.webContents.removeInsertedCSS(t.darkKey); t.darkKey = null; } } catch (_) {}
      try { t.readCssKey = await t.view.webContents.insertCSS(READ_CSS); } catch (_) {}
      try {
        await t.view.webContents.executeJavaScript('(()=>{document.documentElement.style.background="#0f0f13";document.documentElement.style.color="#e7e7ee";document.body.style.background="#0f0f13";window.scrollBy(0,1);window.scrollBy(0,-1);return 1})()', true);
        if (typeof t.view.webContents.invalidate === 'function') t.view.webContents.invalidate();
      } catch (e) { console.log('[readdbg] err', e.message); }
    }
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'فشل وضع القراءة' };
  }
  if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'مقدرتش أطلع المقال' };
  t.reading = true;
  return { ok: true, reading: true, chars: res.chars };
}

const DARK_CSS = [
  'html{filter:invert(1) hue-rotate(180deg);background:#fff !important}',
  'img,video,picture,canvas,svg,iframe,[style*="background-image"]{filter:invert(1) hue-rotate(180deg)}'
].join('\n');

async function applyDark(t) {
  if (!t || t.darkKey) return;
  try {
    t.darkKey = await t.view.webContents.insertCSS(DARK_CSS);
  } catch (e) { t.darkKey = null; }
}

async function removeDark(t) {
  if (!t || !t.darkKey) return;
  try { await t.view.webContents.removeInsertedCSS(t.darkKey); } catch (_) {}
  t.darkKey = null;
}

async function toggleDarkSite() {
  const t = current();
  if (!t || !t.url || t.internal || t.url.startsWith('file:')) {
    return { ok: false, error: 'الوضع الغامق للمواقع بيشتغل على صفحات الويب.' };
  }
  const site = hostOf(t.url);
  if (!site) return { ok: false, error: 'مفيش موقع في الصفحة دي' };
  const list = (settings.get().darkSites || []).slice();
  const i = list.indexOf(site);
  if (i >= 0) {
    list.splice(i, 1);
    applySettings({ darkSites: list });
    await removeDark(t);
    return { ok: true, dark: false, site };
  }
  list.push(site);
  applySettings({ darkSites: list });
  await applyDark(t);
  return { ok: true, dark: true, site };
}

async function runNyxAction(id) {
  const rows = extensions.get();
  const rec = rows.find((r) => r.id === id && r.kind === 'nyx');
  if (!rec || !rec.enabled) return { ok: false, error: 'الإضافة متوقفة' };
  if (rec.action === 'capture-full-page') return captureFullPage(rec);
  if (rec.action === 'reading-mode') return toggleReadingMode();
  if (rec.action === 'dark-mode') return toggleDarkSite();
  return { ok: false, error: 'مفيش أكشن معروف للإضافة دي' };
}

async function captureFullPage(rec) {
  const t = current();
  if (!t || !t.url || t.internal) return { ok: false, error: 'افتح صفحة ويب الأول' };
  const wc = t.view.webContents;
  const [w, h] = win.getContentSize();
  const top = chromeHeight();
  const viewH = Math.max(200, h - top);
  let fullH = viewH;
  try {
    fullH = await wc.executeJavaScript(
      'Math.max(document.body ? document.body.scrollHeight : 0, document.documentElement ? document.documentElement.scrollHeight : 0, window.innerHeight)',
      true);
  } catch (_) {}
  const capped = Math.min(Math.max(viewH, Math.round(fullH)), 16000);
  const oldBounds = { x: 0, y: top, width: t.view.getBounds().width, height: viewH };
  try {
    t.view.setBounds({ x: 0, y: top, width: oldBounds.width, height: capped });
    await new Promise((r) => setTimeout(r, 450));
    const img = await wc.capturePage({ x: 0, y: 0, width: oldBounds.width, height: capped });
    const file = path.join(app.getPath('downloads'), 'nyx-fullpage-' + Date.now() + '.png');
    fs.writeFileSync(file, img.toPNG());
    const size = fs.statSync(file).size;
    setBanner({ text: 'اللقطة اتحفظت: ' + path.basename(file) + ' (' + Math.round(size / 1024) + ' كيلوبايت)', action: null });
    setTimeout(() => setBanner(null), 8000);
    return { ok: true, file, size, height: capped };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'فشلت اللقطة' };
  } finally {
    t.view.setBounds(oldBounds);
  }
}

async function addExtensionFromFolder() {
  const res = await dialog.showOpenDialog(win, {
    title: 'اختار فولدر الإضافة',
    properties: ['openDirectory'],
    buttonLabel: 'حمّل الإضافة'
  });
  if (res.canceled || !res.filePaths.length) return null;
  const dir = res.filePaths[0];
  const rows = extensions.get();
  if (rows.some((r) => r.path === dir)) return null;
  const rec = { id: 'pending-' + Date.now(), name: path.basename(dir), version: '', path: dir, enabled: true };
  rows.push(rec);
  const ok = await loadOneExtension(rec);
  if (!ok) rec.enabled = false;
  extensions.set(rows);
  notifyInternal();
  return { ok, error: extErrors[rec.id] || '' };
}

async function toggleExtension(id) {
  const rows = extensions.get();
  const rec = rows.find((r) => r.id === id);
  if (!rec) return false;
  if (rec.enabled) {
    try { session.fromPartition('persist:nyx').removeExtension(rec.id); } catch (_) {}
    rec.enabled = false;
  } else {
    rec.enabled = await loadOneExtension(rec);
  }
  extensions.set(rows);
  notifyInternal();
  return rec.enabled;
}

async function removeExtension(id) {
  const rows = extensions.get();
  const rec = rows.find((r) => r.id === id);
  if (!rec) return false;
  try { session.fromPartition('persist:nyx').removeExtension(rec.id); } catch (_) {}
  delete extErrors[rec.id];
  extensions.set(rows.filter((r) => r.id !== id));
  notifyInternal();
  return true;
}

/* ---------------------------------------------------------- context menu */

function safeFileName(title, url) {
  const base = (title || hostOf(url) || 'page').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60);
  return (base || 'page') + '.html';
}

async function savePageAs() {
  const t = current();
  if (!t || !t.url || t.internal) return;
  const res = await dialog.showSaveDialog(win, {
    title: 'حفظ الصفحة',
    defaultPath: path.join(app.getPath('downloads'), safeFileName(t.title, t.url)),
    filters: [
      { name: 'صفحة كاملة', extensions: ['html'] },
      { name: 'كل الملفات', extensions: ['*'] }
    ]
  });
  if (res.canceled || !res.filePath) return;
  try {
    await t.view.webContents.savePage(res.filePath, 'HTMLComplete');
    setBanner({ text: 'الصفحة اتحفظت: ' + path.basename(res.filePath), action: null });
    setTimeout(() => setBanner(null), 6000);
  } catch (err) {
    setBanner({ text: 'مقدرتش أحفظ الصفحة: ' + (err && err.message ? err.message : 'خطأ'), action: null });
  }
}

function zoomPercent() {
  const t = current();
  if (!t) return 100;
  const level = t.view.webContents.getZoomLevel();
  return Math.round(Math.pow(1.2, level) * 100);
}

function zoomSet(level) {
  const t = current();
  if (!t) return;
  const next = Math.max(-4, Math.min(6, level));
  t.view.webContents.setZoomLevel(next);
  sendPanelData();
}

function zoomBy(delta) {
  const t = current();
  if (!t) return;
  zoomSet(t.view.webContents.getZoomLevel() + delta);
}

function zoomReset() { zoomSet(0); }

function toggleFullscreen() {
  if (!win || win.isDestroyed()) return;
  win.setFullScreen(!win.isFullScreen());
  pushState();
}

function printPage() {
  const t = current();
  if (!t || !t.url) return;
  t.view.webContents.print({ silent: false, printBackground: true });
}

function openReadingMode() {
  setBanner({ text: 'وضع القراءة لسه مش جاهز في النسخة دي. جاي في التحديث اللي بعده.', action: null });
  setTimeout(() => setBanner(null), 6000);
}

function toggleDevtools() {
  const t = current();
  if (t) t.view.webContents.toggleDevTools();
}

async function viewSource() {
  const t = current();
  if (!t || !t.url || t.internal) return;
  try {
    const html = await t.view.webContents.executeJavaScript(
      'document.documentElement ? document.documentElement.outerHTML : ""', true);
    const esc = String(html || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const file = path.join(os.tmpdir(), 'nyx-source-' + Date.now() + '.html');
    fs.writeFileSync(file, '<!doctype html><meta charset="utf-8"><title>مصدر الصفحة</title>' +
      '<body style="margin:0;background:#0b0b0e;color:#d8d8e0;font:12px ui-monospace,monospace">' +
      '<pre style="white-space:pre-wrap;word-break:break-word;padding:14px">' + esc + '</pre>');
    createTab('file://' + file, { activate: true });
  } catch (_) {
    setBanner({ text: 'مقدرتش أقرا مصدر الصفحة دي.', action: null });
  }
}

function pageMenuItems(p) {
  const t = current();
  const s = settings.get();
  const wc = t ? t.view.webContents : null;
  const params = p || {};
  const canBack = !!(t && t.history.canGoBack());
  const canForward = !!(t && t.history.canGoForward());
  const sel = String(params.selectionText || '').trim();
  const hasSel = !!sel;
  const editable = !!params.isEditable;
  const items = [];

  if (editable || hasSel) {
    if (editable) items.push({ label: 'قص', accelerator: 'Ctrl+X', enabled: hasSel && !!wc, click: () => wc.cut() });
    items.push({ label: 'نسخ', accelerator: 'Ctrl+C', enabled: hasSel && !!wc, click: () => wc.copy() });
    if (editable) {
      let canPaste = false;
      try { canPaste = clipboard.availableFormats().length > 0; } catch (_) {}
      items.push({ label: 'لصق', accelerator: 'Ctrl+V', enabled: canPaste && !!wc, click: () => wc.paste() });
    }
    items.push({ label: 'تحديد الكل', accelerator: 'Ctrl+A', enabled: !!wc, click: () => wc.selectAll() });
    items.push({ type: 'separator' });
  }

  if (params.linkURL) {
    items.push({ label: 'نسخ عنوان الرابط', click: () => clipboard.writeText(params.linkURL) });
    items.push({ label: 'فتح الرابط في تاب جديد', click: () => createTab(params.linkURL, { activate: true }) });
    items.push({ type: 'separator' });
  }

  if (params.mediaType === 'image' && params.srcURL) {
    items.push({ label: 'نسخ الصورة', click: () => { try { wc.copyImageAt(params.x, params.y); } catch (_) {} } });
    items.push({ label: 'نسخ عنوان الصورة', click: () => clipboard.writeText(params.srcURL) });
    items.push({ type: 'separator' });
  }

  items.push(
    { label: 'رجوع', accelerator: 'Alt+Left', enabled: canBack, click: () => back() },
    { label: 'تقدّم', accelerator: 'Alt+Right', enabled: canForward, click: () => forward() },
    { label: 'تحديث', accelerator: 'Ctrl+R', click: () => reload() },
    { type: 'separator' },
    { label: 'اسأل nyx', click: () => openSide() },
    { type: 'separator' },
    { label: 'حفظ باسم…', accelerator: 'Ctrl+S', enabled: !!(t && t.url && !t.internal), click: () => savePageAs() },
    { label: 'طباعة…', accelerator: 'Ctrl+P', enabled: !!(t && t.url && !t.internal), click: () => printPage() },
    { label: 'فتح في وضع القراءة', enabled: !!(t && t.url && !t.internal), click: () => openReadingMode() },
    { label: 'عرض مصدر الصفحة', accelerator: 'Ctrl+U', enabled: !!(t && t.url && !t.internal), click: () => viewSource() }
  );
  if (s.devtools) {
    items.push({ type: 'separator' });
    items.push({ label: 'فحص', accelerator: 'Ctrl+Shift+I', click: () => toggleDevtools() });
  }
  return items;
}

function showPageMenu(params) {
  if (!win || win.isDestroyed()) return;
  const menu = Menu.buildFromTemplate(pageMenuItems(params));
  menu.popup({ window: win });
}

/* --------------------------------------------------------------- settings */

function applyTheme() {
  nativeTheme.themeSource = settings.get().theme || 'dark';
}

function applySettings(next) {
  const merged = Object.assign({}, settings.get(), next);
  settings.set(merged);
  applyTheme();
  pushState();
  notifyInternal();
  return merged;
}

function clearBrowsingData() {
  const ses = session.fromPartition('persist:nyx');
  return Promise.all([
    ses.clearCache(),
    ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers'] })
  ]).then(() => {
    history.set([]);
    notifyInternal();
  });
}

/* ------------------------------------------------------------------- ipc */

function setBanner(next) {
  const same = JSON.stringify(next) === JSON.stringify(banner);
  banner = next;
  if (!same) { layout(); pushState(); }
}

let lastUpd = null;
let updFailures = 0;
let updFailTold = false;
const updAnnounced = new Set();
const updDismissed = new Set();

// Quiet, non-blocking notices. The check and download themselves stay invisible:
// nothing is announced until a build is downloaded and ready to install, and a
// failed check says nothing unless it keeps failing.
function handleUpdaterState(st) {
  lastUpd = Object.assign({}, lastUpd || {}, st);
  {
    const v = st.version || '';
    if (st.status === 'ready') {
      updFailures = 0; updFailTold = false;
      if (v && !updAnnounced.has(v) && !updDismissed.has(v)) {
        updAnnounced.add(v);
        setBanner({ kind: 'ready', version: v, text: 'تحديث ' + v + ' جاهز. أعد تشغيل nyx عشان يتثبت.', action: 'install' });
      }
    } else if (st.status === 'available' || st.status === 'current' || st.status === 'downloading') {
      updFailures = 0; updFailTold = false;
      if (st.status === 'current') setBanner(null);
    } else if (st.status === 'error') {
      updFailures += 1;
      if (updFailures >= 3 && !updFailTold) {
        updFailTold = true;
        setBanner({ kind: 'warn', version: '', text: 'التحديث مش قادر يوصل للسيرفر ' + updFailures + ' مرات. لسه شغال عادي.', action: '' });
      }
    } else if (st.status === 'unconfigured' || st.status === 'dev') {
      setBanner(null);
    }
    notifyInternal();
    pushState();
  }
}

function wireUpdater() {
  updater = new Updater(() => settings.get(), handleUpdaterState);
}

const UPDATE_INTERVAL = 4 * 60 * 60 * 1000; // background re-check every 4 hours
function autoUpdateTick() {
  if (!settings.get().updateAuto) return;
  if (!updater || !updater.configured()) return;
  updater.check(false);
}

function notifyInternal() {
  const data = internalData();
  for (const t of tabs.values()) {
    if (t.internal) t.view.webContents.send('internal:data', data);
  }
}

function internalData() {
  return {
    bookmarks: bookmarks.get(),
    history: history.get(),
    downloads: downloads.get(),
    settings: (() => { const s = Object.assign({}, settings.get()); delete s.updateOwner; delete s.updateRepo; return s; })(),
    engines: Object.entries(ENGINES).map(([id, e]) => ({ id, label: e.label })),
    blocker: { size: blocker ? blocker.size : 0, total: blockedTotal },
    update: lastUpd || (updater ? updater.status() : null),
    resume: (() => { const r = resumeState ? resumeState.get() : { tabs: [] }; return { count: (r.tabs || []).length, at: r.at || 0 }; })(),
    lockOn: lockIsOn(),
    ai: aiInfo(),
    extensions: extList(),
    library: libraryList(),
    extActions: extList().filter((e) => e.enabled && e.pinned && e.action && e.action !== 'none')
      .map((e) => ({ id: e.id, name: e.name, action: e.action })),
    version: app.getVersion(),
    chromium: process.versions.chrome,
    electron: process.versions.electron
  };
}

ipcMain.handle('internal:get', () => internalData());
ipcMain.handle('internal:call', async (_e, msg) => {
  if (!msg || !msg.method) return null;
  switch (msg.method) {
    case 'bookmark:remove': {
      bookmarks.set(bookmarks.get().filter((b) => b.id !== msg.id));
      notifyInternal(); pushState(); return true;
    }
    case 'history:clear': history.set([]); notifyInternal(); return true;
    case 'history:remove': history.set(history.get().filter((h) => h.ts !== msg.ts)); notifyInternal(); return true;
    case 'downloads:clear': downloads.set([]); notifyInternal(); return true;
    case 'downloads:open': {
      const d = downloads.get().find((x) => x.id === msg.id);
      if (d && d.path) shell.openPath(d.path);
      return true;
    }
    case 'downloads:reveal': {
      const d = downloads.get().find((x) => x.id === msg.id);
      if (d && d.path) shell.showItemInFolder(d.path);
      return true;
    }
    case 'lock:set': {
      const pass = String(msg.pass || '');
      if (pass.length < 4) return { ok: false, error: 'الباسورد لازم ٤ حروف على الأقل' };
      secure.set('lock', Lock.hash(pass));
      lockRec = secure.get('lock');
      applySettings({ lockOn: true });
      notifyInternal();
      return { ok: true };
    }
    case 'lock:off': {
      if (!lockRec) return { ok: true };
      if (!Lock.verify(String(msg.pass || ''), lockRec)) return { ok: false, error: 'الباسورد غلط' };
      secure.set('lock', null);
      lockRec = null;
      applySettings({ lockOn: false });
      notifyInternal();
      return { ok: true };
    }
    case 'lock:now': return lockNow();
    case 'resume:open': {
      const r = resumeState ? resumeState.get() : { tabs: [] };
      const list = (r.tabs || []).filter((u) => /^https?:/i.test(u)).slice(0, 12);
      if (!list.length) return { ok: false, opened: 0 };
      const blank = current();
      list.forEach((u, i) => createTab(u, { activate: i === 0 }));
      if (blank && blank.internal && !blank.url) closeTab(blank.id);
      return { ok: true, opened: list.length };
    }
    case 'settings:set': {
      const patch = Object.assign({}, msg.patch || {});
      delete patch.updateOwner; delete patch.updateRepo;
      if (patch.mode === 'lite' || patch.mode === 'pro') {
        patch.modeChosen = true;
        patch.sleepAfterMin = patch.mode === 'lite' ? 5 : 30;
      }
      return applySettings(patch);
    }
    case 'update:check': return updater ? updater.check(true) : null;
    case 'update:install': return updater ? updater.quitAndInstall() : false;
    case 'update:clear-banner': setBanner(null); return true;
    case 'go': { const u = normalize(msg.text); if (u) createTab(u, { activate: true }); return true; }
    case 'open': if (msg.page) openInternal(String(msg.page)); return true;
    case 'open-url': if (msg.url) createTab(String(msg.url), { activate: true }); return true;
    case 'open-side': toggleSide(); return true;
    case 'profile:save': {
      const patch = { onboarded: true, profileName: String(msg.name || '').slice(0, 60), modeChosen: true };
      if (msg.theme === 'dark' || msg.theme === 'light' || msg.theme === 'system') patch.theme = msg.theme;
      if (msg.mode === 'lite' || msg.mode === 'pro') { patch.mode = msg.mode; patch.sleepAfterMin = msg.mode === 'lite' ? 5 : 30; }
      applySettings(patch);
      const t = current();
      if (t && String(t.url || '').includes('welcome.html')) {
        t.internal = true;
        t.view.webContents.loadFile(NEWTAB);
      }
      return true;
    }
    case 'ai:key': return setAiKey(msg.value);
    case 'nyx:key': return setNyxKey(msg.value);
    case 'nyx:balance': return nyxBalance();
    case 'ext:inspect': {
      const res = await dialog.showOpenDialog(win, { title: 'اختار فولدر الإضافة', properties: ['openDirectory'], buttonLabel: 'افحص' });
      if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
      return Object.assign({ dir: res.filePaths[0] }, inspectExtensionDir(res.filePaths[0]));
    }
    case 'ext:library': return libraryList();
    case 'ext:inspect-pkg': {
      const res = await dialog.showOpenDialog(win, { title: 'اختار حزمة nyx', properties: ['openFile'], filters: [{ name: 'حزمة nyx', extensions: ['nyxext'] }], buttonLabel: 'افحص' });
      if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
      return inspectNyxPackage(res.filePaths[0]);
    }
    case 'ext:install-pkg': return installNyxPackage(msg.file, msg.sha256);
    case 'ext:run': return runNyxAction(msg.id);
    case 'ext:add': return addExtensionFromFolder();
    case 'ext:pin': {
      const list = (settings.get().pinnedExts || []).slice();
      const i = list.indexOf(msg.id);
      if (i >= 0) list.splice(i, 1); else list.push(msg.id);
      applySettings({ pinnedExts: list });
      return { ok: true, pinned: i < 0 };
    }
    case 'ext:toggle': return toggleExtension(msg.id);
    case 'ext:remove': return removeExtension(msg.id);
    case 'data:clear': clearBrowsingData(); return true;
    case 'open': if (msg.url) createTab(normalize(msg.url), { activate: true }); return true;
    default: return null;
  }
});

ipcMain.handle('side:state', () => sideSnapshot());
ipcMain.handle('side:act', (_e, msg) => {
  if (!msg || !msg.type) return null;
  switch (msg.type) {
    case 'close': closeSide(); return true;
    case 'summarise': sidePrepare('summary'); return true;
    case 'translate': sidePrepare('translate'); return true;
    case 'send': sideSend(); return true;
    case 'cancel': sideState = { status: 'idle', mode: '', result: '', error: '', meta: null, pending: null }; pushSide(); return true;
    case 'settings': closeSide(); openInternal('settings'); return true;
    case 'copy': if (msg.text) clipboard.writeText(String(msg.text)); return true;
    case 'clear-site': {
      const t = current();
      if (!t || !/^https?:/i.test(t.url)) return false;
      const origin = new URL(t.url).origin;
      const ses2 = session.fromPartition('persist:nyx');
      ses2.clearStorageData({ origin, storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers'] })
        .then(() => { setBanner({ kind: 'warn', version: '', text: 'اتمسحت بيانات ' + hostOf(origin) + ' (كوكيز وتخزين محلي).', action: '' }); })
        .catch(() => {});
      return true;
    }
    case 'close-tab-id': { if (msg.id) closeTab(msg.id); return true; }
    case 'import-chrome': {
      const dir = String(msg.dir || '');
      if (!dir) return false;
      const books = ChromeImport.readBookmarks(dir);
      const hist = ChromeImport.readHistory(dir, 800);
      const bm = bookmarks.get().slice();
      const seen = new Set(bm.map((b) => b.url));
      let added = 0;
      for (const b of books) {
        if (seen.has(b.url)) continue;
        seen.add(b.url);
        bm.push({ url: b.url, title: b.title, ts: Date.now() });
        added++;
      }
      if (added) bookmarks.set(bm);
      const hAll = history.get().slice();
      const hSeen = new Set(hAll.map((h) => h.url));
      let hAdded = 0;
      for (const h of hist) {
        if (hSeen.has(h.url)) continue;
        hSeen.add(h.url);
        hAll.push({ url: h.url, title: h.title, ts: h.at || Date.now() });
        hAdded++;
      }
      if (hAdded) history.set(hAll.slice(-5000));
      setBanner({
        kind: 'warn', version: '',
        text: 'اتنقل من كروم: ' + added + ' مفضلة و' + hAdded + ' صفحة في السجل. الباسوردات محتاجة تصدير CSV من كروم.',
        action: ''
      });
      sendPanelData();
      return true;
    }
    case 'voice-missing':
      setBanner({ kind: 'warn', version: '', text: 'مفيش صوت عربي متسطّب على الجهاز. ضيف صوت عربي من إعدادات ويندوز عشان القراءة بصوت تشتغل.', action: '' });
      return true;
    case 'session-key': sessionKey = String(msg.value || '').trim(); pushSide(); return true;
    case 'forget-key': sessionKey = ''; pushSide(); return true;
    case 'chat-send': nyxChatSend(msg.text); return true;
    case 'chat-unstick': nyxChat.busy = false; pushSide(); return true;
    case 'chat-clear':
      nyxChat.messages = []; nyxChat.lastCost = null; nyxChat.error = ''; saveChat(); pushSide(); return true;
    case 'chat-balance': return nyxBalance();
    case 'nyx-settings': closeSide(); openInternal('settings'); return true;
    default: return null;
  }
});

/* ------------------------------------------------------------------- lock */

function loadLock() {
  lockRec = secure.get('lock') || null;
  if (!lockRec && settings.get().lockOn) applySettings({ lockOn: false });
}

const lockIsOn = () => !!settings.get().lockOn && !!lockRec;

function lockNow() {
  if (!lockIsOn()) return false;
  locked = true;
  closePanel();
  if (sideOpen) closeSide();
  layout();
  pushState();
  return true;
}

function tryUnlock(pass) {
  if (!lockIsOn()) { locked = false; pushState(); return { ok: true }; }
  const now = Date.now();
  if (now < lockNotBefore) return { ok: false, wait: Math.ceil((lockNotBefore - now) / 1000) };
  if (!Lock.verify(pass, lockRec)) {
    lockFails++;
    if (lockFails >= 5) lockNotBefore = Date.now() + Math.min(60000, 2000 * Math.pow(2, lockFails - 5));
    return { ok: false, fails: lockFails, wait: lockNotBefore > Date.now() ? Math.ceil((lockNotBefore - Date.now()) / 1000) : 0 };
  }
  lockFails = 0;
  lockNotBefore = 0;
  locked = false;
  pushState();
  startBrowser();
  return { ok: true };
}

/* ---------------------------------------------------------------- startup */

function startBrowser() {
  if (tabs.size) { pushState(); return; }
  const args = process.argv.slice(1).filter((a) => !a.startsWith('-') && a !== '.' && a !== __dirname && /^https?:/i.test(a));
  const saved = sessionState.get();
  if (args.length) {
    args.forEach((u, i) => createTab(u, { activate: i === 0 }));
  } else if (settings.get().restoreSession && Array.isArray(saved.tabs) && saved.tabs.length) {
    saved.tabs.forEach((u, i) => createTab(u, { activate: i === saved.active }));
    if (!tabs.size) createTab(null, { activate: true });
  } else if (!settings.get().onboarded) {
    createTab('file://' + WELCOME, { activate: true });
  } else {
    createTab(null, { activate: true });
  }
  startSleepTimer();
}

/* ----------------------------------------------------------------- window */

function createWindow() {
  win = new BrowserWindow({
    width: Number(process.env.NYX_WIN) || 1380,
    height: Number(process.env.NYX_WINH) || 900,
    minWidth: 940,
    minHeight: 620,
    show: false,
    frame: false,
    backgroundColor: '#0b0b0e',
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.loadFile(path.join(UI, 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('resize', () => { layout(); if (panel && panelKind) openPanel(panelKind); });
  win.on('maximize', () => { layout(); pushState(); });
  win.on('unmaximize', () => { layout(); pushState(); });
  win.on('closed', () => { win = null; });
  win.on('blur', closePanel);
  hookKeys(win.webContents);

  ipcMain.on('ui', (_e, msg) => {
    if (!msg || !msg.type) return;
    switch (msg.type) {
      case 'new-tab': createTab(msg.url ? normalize(msg.url) : null, { activate: true }); break;
      case 'unlock': {
        const r = tryUnlock(msg.pass);
        if (!r.ok) win.webContents.send('lock-fail', r);
        break;
      }
      case 'lock-now': {
        if (!lockNow()) setBanner({ kind: 'warn', version: '', text: 'مفيش باسورد متظبط للقفل. ظبطه من الإعدادات.', action: '' });
        break;
      }
      case 'close-tab': closeTab(msg.id || activeId); break;
      case 'select-tab': selectTab(msg.id); break;
      case 'go': go(msg.text); break;
      case 'back': back(); break;
      case 'forward': forward(); break;
      case 'reload': reload(); break;
      case 'stop': { const t = current(); if (t) t.view.webContents.stop(); break; }
      case 'minimize': win.minimize(); break;
      case 'maximize': win.isMaximized() ? win.unmaximize() : win.maximize(); break;
      case 'close': win.close(); break;
      case 'devtools': { const t = current(); if (t) t.view.webContents.toggleDevTools(); break; }
      case 'side': toggleSide(); break;
      case 'ext-run-from-bar':
        runNyxAction(msg.id).then((r) => {
          if (r && !r.ok) setBanner({ kind: 'warn', version: '', text: r.error || 'الإضافة مشتغلتش', action: '' });
        });
        break;
      case 'menu': openPanel('menu', msg.rect); break;
      case 'tabs-panel': openPanel('tabs', msg.rect); break;
      case 'import-panel': openPanel('import', msg.rect); break;
      case 'profile': openPanel('profile', msg.rect); break;
      case 'shield': openPanel('shield'); break;
      case 'video': videoProbe().then(() => openPanel('video')); break;
      case 'video-get': videoDownload(msg.url); break;
      case 'bookmark': toggleBookmark(); break;
      case 'panel-close': closePanel(); break;
      case 'banner-install': if (updater) updater.quitAndInstall(); break;
      case 'banner-open-external': {
        const t = current();
        if (t && /^https?:/i.test(t.url)) shell.openExternal(t.url);
        setBanner(null);
        break;
      }
      case 'banner-dismiss': {
        if (banner && banner.version) updDismissed.add(banner.version);
        setBanner(null);
        break;
      }
      default: break;
    }
  });

  ipcMain.on('panel:act', (_e, msg) => {
    if (!msg || !msg.type) return;
    switch (msg.type) {
      case 'close': closePanel(); break;
      case 'bookmarks': closePanel(); openInternal('bookmarks'); break;
      case 'history': closePanel(); openInternal('history'); break;
      case 'downloads': closePanel(); openInternal('downloads'); break;
      case 'settings': closePanel(); openInternal('settings'); break;
      case 'extensions': closePanel(); openInternal('extensions'); break;
      case 'shortcuts': closePanel(); openInternal('shortcuts'); break;
      case 'edit-profile': closePanel(); createTab('file://' + WELCOME, { activate: true }); break;
      case 'new-tab': closePanel(); createTab(null, { activate: true }); break;
      case 'reload': closePanel(); reload(); break;
      case 'devtools': closePanel(); { const t = current(); if (t) t.view.webContents.toggleDevTools(); } break;
      case 'toggle-site': {
        const t = current();
        const site = t ? hostOf(t.url) : '';
        if (!site) break;
        const list = settings.get().allowlist.slice();
        const i = list.indexOf(site);
        if (i >= 0) list.splice(i, 1); else list.push(site);
        applySettings({ allowlist: list });
        sendPanelData();
        break;
      }
      case 'toggle-blocker': applySettings({ blocker: !settings.get().blocker }); sendPanelData(); break;
      case 'toggle-sleep': {
        const on = !settings.get().sleepOn;
        applySettings({ sleepOn: on });
        if (on) sleepIdle();
        sendPanelData();
        break;
      }
      case 'sleep-now': {
        const n = sleepAllNow();
        setBanner({ kind: 'ok', version: '', text: n ? ('نوّمت ' + n + ' تاب ووفّرت رام') : 'مفيش تابات بعيدة تنام دلوقتي', action: '' });
        sendPanelData();
        break;
      }
      case 'wake-tab': wakeTab(msg.id); pushState(); sendPanelData(); break;
      case 'lock-now': closePanel(); lockNow(); break;
      case 'close-tab-id': closeTab(msg.id); sendPanelData(); break;
      case 'video-get': videoDownload(msg.url); break;
      case 'print': closePanel(); printPage(); break;
      case 'save': closePanel(); savePageAs(); break;
      case 'source': closePanel(); viewSource(); break;
      case 'translate': closePanel(); openSide(); sidePrepare('translate'); break;
      case 'zoom-in': zoomBy(1); break;
      case 'zoom-out': zoomBy(-1); break;
      case 'zoom-reset': zoomReset(); break;
      case 'fullscreen': closePanel(); toggleFullscreen(); break;
      case 'quit': app.quit(); break;
      case 'resize': {
        if (panel && panelKind) {
          const b = panel.getBounds();
          const h2 = Math.max(120, Math.min(560, Number(msg.h) || 0));
          if (h2 && h2 !== b.height) panel.setBounds({ x: b.x, y: b.y, width: b.width, height: h2 });
        }
        break;
      }
      case 'bookmark': toggleBookmark(); sendPanelData(); break;
      default: break;
    }
  });

  win.webContents.once('did-finish-load', () => {
    if (lockIsOn() && !lockSkipOnce) {
      locked = true;
      pushState();
    } else {
      startBrowser();
    }
    if (process.env.NYX_OPEN) {
      openInternal(process.env.NYX_OPEN);
      if (process.env.NYX_SCROLL) {
        setTimeout(() => {
          const t = [...tabs.values()].find((x) => x.internal);
          if (t) t.view.webContents.executeJavaScript('(() => { const h = [...document.querySelectorAll(\'h2\')].find((n) => n.textContent.trim() === \'التحديثات\'); if (h) h.scrollIntoView({ block: \'center\' }); })()').catch(() => {});
        }, 1500);
      }
    }
    const rectJs = "(id) => { const b = document.getElementById(id).getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; }";
    if (process.env.NYX_MENU) setTimeout(async () => {
      let r = null;
      try { r = await win.webContents.executeJavaScript(`(${rectJs})('menu')`); } catch (_) {}
      openPanel('menu', r);
    }, 1200);
    if (process.env.NYX_PROFILE) setTimeout(async () => {
      let r = null;
      try { r = await win.webContents.executeJavaScript(`(${rectJs})('avatar')`); } catch (_) {}
      openPanel('profile', r);
    }, 1200);
    if (process.env.NYX_EXT_RUN) setTimeout(async () => {
      const r = await runNyxAction(process.env.NYX_EXT_RUN);
      console.log('[ext:run]', JSON.stringify(r));
    }, 6000);
    if (process.env.NYX_NYXKEY) setTimeout(() => { setNyxKey(process.env.NYX_NYXKEY); }, 2500);
    if (process.env.NYX_NYXKEY_FILE) setTimeout(() => {
      try {
        const v = fs.readFileSync(process.env.NYX_NYXKEY_FILE, 'utf8').trim();
        if (v) setNyxKey(v);
        console.log('[nyx:keyfile]', v ? 'loaded' : 'empty');
      } catch (e) { console.log('[nyx:keyfile:err]', e && e.message); }
    }, 2500);
    if (process.env.NYX_AIKEY_FILE) setTimeout(() => {
      try {
        const v = fs.readFileSync(process.env.NYX_AIKEY_FILE, 'utf8').trim();
        if (v) sessionKey = v;
        console.log('[ai:keyfile]', v ? 'loaded' : 'empty');
      } catch (e) { console.log('[ai:keyfile:err]', e && e.message); }
    }, 2500);
    if (process.env.NYX_SIDE) setTimeout(() => { openSide(); }, Number(process.env.NYX_SIDE) || 4000);
    if (process.env.NYX_CHAT_SEND) setTimeout(() => { nyxChatSend(process.env.NYX_CHAT_SEND); }, Number(process.env.NYX_CHAT_AT) || 7000);
    if (process.env.NYX_READ_EXIT) setTimeout(async () => {
      try {
        const wc = current().view.webContents;
        const r = await wc.executeJavaScript('(()=>{const b=document.getElementById("nyx-exit"); if(!b) return "no-button"; b.click(); return "clicked"})()', true);
        console.log('[read:exit]', r);
        setTimeout(async () => {
          try {
            const st = await wc.executeJavaScript('({url:location.href, hasRead: !!document.getElementById("nyx-read")})', true);
            console.log('[read:after]', JSON.stringify(st));
          } catch (e) { console.log('[read:after:err]', e && e.message); }
        }, 5000);
      } catch (e) { console.log('[read:exit:err]', e && e.message); }
    }, 9000);
    if (process.env.NYX_PAGE_STATE) setTimeout(async () => {
      try {
        const st = await current().view.webContents.executeJavaScript('({url:location.href, hasRead: !!document.getElementById("nyx-read"), title: document.title})', true);
        console.log('[page:state]', JSON.stringify(st));
      } catch (e) { console.log('[page:state:err]', e && e.message); }
    }, Number(process.env.NYX_PAGE_STATE) || 15000);
    console.log('[startup]', Date.now() - BOOT_T0);
    if (process.env.NYX_LOADTEST) {
      setTimeout(async () => {
        const urls = String(process.env.NYX_LOADTEST).split(',').map((s) => s.trim()).filter(Boolean);
        const out = [];
        for (const url of urls) {
          const id = createTab(url, { activate: true });
          const t = tabs.get(id);
          const wc = t && t.view.webContents;
          if (!wc) { out.push({ url, ok: false, ms: null, timing: null }); continue; }
          const t0 = Date.now();
          const ok = await new Promise((resolve) => {
            let done = false;
            const fin = (v) => { if (!done) { done = true; resolve(v); } };
            wc.once('did-finish-load', () => fin(true));
            wc.once('did-fail-load', () => fin(false));
            setTimeout(() => fin(false), 45000);
          });
          const ms = Date.now() - t0;
          let timing = null;
          try {
            timing = await wc.executeJavaScript("(() => { const n = performance.getEntriesByType('navigation')[0]; return n ? { ttfb: Math.round(n.responseStart), dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) } : null; })()");
          } catch (_) {}
          out.push({ url, ok, ms, timing });
          await new Promise((r) => setTimeout(r, 1200));
        }
        console.log('[loadtest]', JSON.stringify(out));
        if (process.env.NYX_LOADTEST_OUT) {
          try { fs.writeFileSync(process.env.NYX_LOADTEST_OUT, JSON.stringify(out, null, 1)); } catch (_) {}
        }
      }, Number(process.env.NYX_LOADTEST_AT) || 5000);
    }
    if (process.env.NYX_EVAL_CHROME) {
      setTimeout(async () => {
        try {
          const r = await win.webContents.executeJavaScript(process.env.NYX_EVAL_CHROME);
          console.log('[chrome:eval]', JSON.stringify(r));
        } catch (e) { console.log('[chrome:eval:err]', e && e.message); }
      }, Number(process.env.NYX_EVAL_AT) || 5000);
    }
    if (process.env.NYX_EVAL) {
      setTimeout(async () => {
        const t = current();
        if (!t) { console.log('[eval] no active tab'); return; }
        try {
          const r = await t.view.webContents.executeJavaScript(process.env.NYX_EVAL);
          console.log('[eval]', JSON.stringify(r));
        } catch (e) { console.log('[eval:err]', e && e.message); }
      }, 2500);
    }
  });
}

let sessionTimer = null;
function saveSession() {
  if (sessionTimer) clearTimeout(sessionTimer);
  sessionTimer = setTimeout(() => {
    sessionTimer = null;
    const live = order.map((id) => tabs.get(id)).filter((t) => t && t.url && !t.url.startsWith('file:'));
    const active = Math.max(0, live.findIndex((t) => t.id === activeId));
    sessionState.set({ tabs: live.map((t) => t.url), active, savedAt: Date.now() });
    if (live.length && resumeState) {
      resumeState.set({ tabs: live.map((t) => t.url).slice(0, 20), at: Date.now() });
    }
  }, 800);
}

app.commandLine.appendSwitch('force-color-profile', 'srgb');

app.whenReady().then(async () => {
  const liteAtBoot = (() => { try { return new Store(app.getPath('userData'), 'settings', SETTINGS_DEFAULT).get().mode === 'lite'; } catch (_) { return false; } })();
  if (liteAtBoot) {
    console.log('[drm] lite mode: skipping the Widevine component download');
  } else {
    try {
      const { components } = require('electron');
      if (components && typeof components.whenReady === 'function') {
        await components.whenReady();
        console.log('[drm] components ready');
      } else {
        console.log('[drm] components API not present in this build');
      }
    } catch (e) { console.log('[drm] components error:', e && e.message); }
  }
  if (process.env.NYX_ARGV) {
    console.log('[argv]', JSON.stringify(process.argv));
    console.log('[switches]', JSON.stringify({
      rdp: app.commandLine.hasSwitch('remote-debugging-port'),
      automation: app.commandLine.hasSwitch('enable-automation'),
      noSandbox: app.commandLine.hasSwitch('no-sandbox'),
      disableGpu: app.commandLine.hasSwitch('disable-gpu'),
      headless: app.commandLine.hasSwitch('headless'),
      disableExtensions: app.commandLine.hasSwitch('disable-extensions'),
      forceColor: app.commandLine.getSwitchValue('force-color-profile')
    }));
  }
  const dir = app.getPath('userData');
  settings = new Store(dir, 'settings', SETTINGS_DEFAULT);
  settings.set(Object.assign({}, SETTINGS_DEFAULT, settings.get(), { updateOwner: 'Mohameddd20', updateRepo: 'nyx-browser' }));
  bookmarks = new Store(dir, 'bookmarks', []);
  history = new Store(dir, 'history', []);
  downloads = new Store(dir, 'downloads', []);
  sessionState = new Store(dir, 'session', { tabs: [], active: 0 });
  resumeState = new Store(dir, 'resume', { tabs: [], at: 0 });
  secure = new SecureStore(dir, 'secrets');
  chatStore = new Store(dir, 'nyx-chat', { messages: [], balance: null });
  loadChat();
  extensions = new Store(dir, 'extensions', []);

  loadLock();
  if (process.env.NYX_LOCK_SET) {
    secure.set('lock', Lock.hash(process.env.NYX_LOCK_SET));
    lockRec = secure.get('lock');
    applySettings({ lockOn: true });
    lockSkipOnce = true;
    console.log('[lock:set]', !!lockRec);
  }
  if (process.env.NYX_LOCK_OFF) {
    secure.set('lock', null);
    lockRec = null;
    applySettings({ lockOn: false });
    console.log('[lock:off]');
  }
  blocker = new Blocker(dir);
  blocker.load();
  blocker.refreshIfStale();
  if (process.env.NYX_SLEEP_MIN) applySettings({ sleepAfterMin: Number(process.env.NYX_SLEEP_MIN) || 1 });

  if (process.env.NYX_UA) {
    const ua = process.env.NYX_UA;
    app.userAgentFallback = ua;
    session.fromPartition('persist:nyx').setUserAgent(ua);
  }
  applyTheme();
  const ses = session.fromPartition('persist:nyx');
  wireBlocker(ses);
  wireDownloads(ses);
  wirePermissions(ses);
  console.log('[secure] os store available:', secure.available());
  captureSessionCookies(ses);
  const restoredCookies = await restoreSessionCookies(ses);
  if (restoredCookies) console.log('[session] restored', restoredCookies, 'cookies');

  createWindow();
  if (process.env.NYX_DRM_TEST) setTimeout(() => setBanner({ kind: 'warn', version: '', text: 'الفيديو محمي بحقوق ومش هيشتغل في المتصفح ده', action: 'open-external' }), 6000);
  if (process.env.NYX_OPEN_PANEL) setTimeout(() => openPanel(process.env.NYX_OPEN_PANEL), Number(process.env.NYX_PANEL_AT) || 4000);
  if (process.env.NYX_SLEEP_NOW) setTimeout(() => {
    const n = sleepAllNow();
    console.log('[sleep:now]', new Date().toISOString(), n, JSON.stringify(sleepStats()));
  }, Number(process.env.NYX_SLEEP_NOW) * 1000);
  if (process.env.NYX_SCENE === 'sleep') {
    const t0 = Date.now();
    const log = (...a) => console.log('[scene]', ((Date.now() - t0) / 1000).toFixed(1), ...a);
    const waitTabs = (n, cb) => {
      if (tabs.size >= n) return cb();
      if (Date.now() - t0 > 30000) return log('timeout waiting for tabs');
      setTimeout(() => waitTabs(n, cb), 300);
    };
    waitTabs(3, () => {
      log('tabs ready', tabs.size);
      setTimeout(() => {
        log('slept', sleepAllNow(), JSON.stringify(sleepStats()));
        setTimeout(() => {
          openPanel('tabs');
          log('panel open');
          setTimeout(() => {
            const t = order.map((id) => tabs.get(id)).find((x) => x && x.sleeping);
            log('picking', t && t.id, t && t.sleepSaved && t.sleepSaved.url);
            if (!t) return;
            selectTab(t.id);
            setTimeout(() => {
              const a = tabs.get(t.id);
              log('after wake', JSON.stringify({ sleeping: a.sleeping, view: !!a.view, url: a.url, title: a.title }));
            }, 6000);
          }, 4000);
        }, 2000);
      }, 7000);
    });
  }
  if (process.env.NYX_WAKE_TEST) setTimeout(() => {
    console.log('[wake:test:at]', new Date().toISOString(), JSON.stringify(order.map((id) => { const x = tabs.get(id); return { id, sleeping: !!(x && x.sleeping) }; })));
    const t = order.map((id) => tabs.get(id)).find((x) => x && x.sleeping);
    if (!t) { console.log('[wake:test] no sleeping tab'); return; }
    console.log('[wake:test] sleeping', t.id, t.sleepSaved && t.sleepSaved.url);
    selectTab(t.id);
    setTimeout(() => {
      const after = tabs.get(t.id);
      console.log('[wake:after]', JSON.stringify({ sleeping: after.sleeping, view: !!after.view, url: after.url, title: after.title }));
    }, 4000);
  }, Number(process.env.NYX_WAKE_AT) || 13);
  if (process.env.NYX_STATS) setTimeout(() => {
    console.log('[stats]', JSON.stringify({ tabs: tabList(), stats: sleepStats(), locked, lockOn: lockIsOn() }));
  }, Number(process.env.NYX_STATS) * 1000);
  if (process.env.NYX_LOCK_PASS) setTimeout(() => {
    const r = tryUnlock(process.env.NYX_LOCK_PASS);
    console.log('[lock:unlock]', JSON.stringify(r));
    if (r && r.ok) setTimeout(() => console.log('[lock:tabs]', tabs.size), 1800);
  }, Number(process.env.NYX_UNLOCK_AT) || 3);
  if (process.env.NYX_QUIT_AT) setTimeout(() => app.quit(), Number(process.env.NYX_QUIT_AT));
  wireUpdater();
  restoreExtensions();
  if (settings.get().updateAuto) {
    setTimeout(autoUpdateTick, 9000);
    setInterval(autoUpdateTick, UPDATE_INTERVAL);
  }
  if (process.env.NYX_UPD === 'ready') setTimeout(() => handleUpdaterState({ status: 'ready', version: '0.3.2' }), 3000);
  if (process.env.NYX_UPD === 'checking') setTimeout(() => handleUpdaterState({ status: 'checking' }), Number(process.env.NYX_UPD_AT) || 3000);
  if (process.env.NYX_UPD === 'downloading') {
    const at = Number(process.env.NYX_UPD_AT) || 3000;
    [8, 34, 61, 73].forEach((p, i) => setTimeout(() => handleUpdaterState({ status: 'downloading', percent: p, version: '0.8.1' }), at + i * 700));
  }
  if (process.env.NYX_UPD === 'fail') setTimeout(() => {
    handleUpdaterState({ status: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' });
    handleUpdaterState({ status: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' });
    handleUpdaterState({ status: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' });
  }, 3000);

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', () => {
  for (const st of [settings, bookmarks, history, downloads, sessionState, resumeState]) if (st) st.flush();
});

app.on('window-all-closed', () => {
  if (settings && settings.get().clearOnExit) clearBrowsingData();
  for (const s of [settings, bookmarks, history, downloads, sessionState, resumeState]) if (s) s.flush();
  app.quit();
});
