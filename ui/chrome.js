'use strict';

const tabsEl = document.getElementById('tabs');
const address = document.getElementById('address');
const scheme = document.getElementById('scheme');
const backBtn = document.getElementById('back');
const fwdBtn = document.getElementById('forward');
const reloadBtn = document.getElementById('reload');
const progress = document.getElementById('progress');
const star = document.getElementById('star');
const shield = document.getElementById('shield');
const shieldCount = document.getElementById('shieldCount');
const bannerEl = document.getElementById('banner');
const bannerText = document.getElementById('bannerText');
const bannerBtn = document.getElementById('bannerBtn');
const bannerClose = document.getElementById('bannerClose');
const updPill = document.getElementById('updPill');
const updText = document.getElementById('updText');
const updTrack = document.getElementById('updTrack');
const updBar = document.getElementById('updBar');

let state = {
  tabs: [], activeId: null, url: '', display: '', loading: false,
  canBack: false, canForward: false, blocked: 0, blockedTotal: 0,
  site: '', blockerOnSite: true, bookmarked: false, banner: null
};
let editing = false;

const send = (msg) => window.browser.send(msg);

function closeIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M4.4 4.4l7.2 7.2M11.6 4.4l-7.2 7.2');
  svg.appendChild(p);
  return svg;
}

function renderTabs() {
  const frag = document.createDocumentFragment();
  for (const tab of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.id === state.activeId ? ' active' : '')
      + (tab.loading ? ' loading' : '') + (tab.sleeping ? ' sleeping' : '');
    el.dataset.id = String(tab.id);
    el.title = tab.title || '';

    let icon;
    if (tab.favicon) {
      icon = document.createElement('img');
      icon.className = 'tab-fav';
      icon.src = tab.favicon;
      icon.addEventListener('error', () => { icon.style.visibility = 'hidden'; });
    } else {
      icon = document.createElement('span');
      icon.className = 'tab-dot';
    }

    const label = document.createElement('span');
    label.className = 'tab-title';
    label.textContent = tab.title || 'تبويب جديد';

    const close = document.createElement('button');
    close.className = 'tab-close';
    close.type = 'button';
    close.setAttribute('aria-label', 'إغلاق');
    close.appendChild(closeIcon());

    el.append(icon, label, close);
    if (tab.sleeping) {
      const z = document.createElement('span');
      z.className = 'tab-sleep';
      z.textContent = '☾';
      z.title = 'التاب نايم، هيفتح لما تدوس عليه';
      el.insertBefore(z, close);
    }
    frag.appendChild(el);
  }
  tabsEl.replaceChildren(frag);
  requestAnimationFrame(fitTabs);
}

/* --- tab strip fitting: shrink, then favicon-only, then scroll with a counter --- */
const overflowBtn = document.getElementById('tabOverflow');

function fitTabs() {
  const items = [...tabsEl.querySelectorAll('.tab')];
  if (!items.length) { overflowBtn.hidden = true; overflowBtn.textContent = ''; return; }
  const apply = (_width) => {};
  const fits = () => tabsEl.scrollWidth <= tabsEl.clientWidth;
  const FLOOR = 92;
  const search = () => {
    apply(FLOOR);
    if (!fits()) return FLOOR;
    let lo = FLOOR + 1, hi = 220, best = FLOOR;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      apply(mid);
      if (fits()) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return best;
  };
  let best = search();
  apply(best);
  updateOverflow();
  if (!overflowBtn.hidden) {
    best = search();
    apply(best);
    updateOverflow();
  }
  for (const el of items) el.classList.toggle('icon-only', false);
  const active = tabsEl.querySelector('.tab.active');
  if (active) {
    const c = tabsEl.getBoundingClientRect();
    const b = active.getBoundingClientRect();
    const l = b.left - c.left + tabsEl.scrollLeft;
    const r = l + b.width;
    if (l < tabsEl.scrollLeft) tabsEl.scrollLeft = Math.max(0, l - 4);
    else if (r > tabsEl.scrollLeft + tabsEl.clientWidth) tabsEl.scrollLeft = r - tabsEl.clientWidth + 4;
  }
}

function updateOverflow() {
  const items = [...tabsEl.querySelectorAll('.tab')];
  const c = tabsEl.getBoundingClientRect();
  const left = c.left, right = c.right;
  const hidden = items.filter((el) => {
    const b = el.getBoundingClientRect();
    return b.left < left - 2 || b.right > right + 2;
  });
  if (!hidden.length) { overflowBtn.hidden = true; overflowBtn.textContent = ''; return; }
  overflowBtn.hidden = false;
  overflowBtn.textContent = '+' + hidden.length;
  overflowBtn.title = hidden.length + ' تبويب مخفي';
}

overflowBtn.addEventListener('click', () => {
  const items = [...tabsEl.querySelectorAll('.tab')];
  const c = tabsEl.getBoundingClientRect();
  const next = items.find((el) => el.getBoundingClientRect().right > c.right + 1);
  if (!next) { tabsEl.scrollLeft = 0; return; }
  const b = next.getBoundingClientRect();
  tabsEl.scrollLeft += b.left - c.left - 4;
});

tabsEl.addEventListener('scroll', () => requestAnimationFrame(updateOverflow), { passive: true });
window.addEventListener('resize', () => requestAnimationFrame(fitTabs));
new ResizeObserver(() => requestAnimationFrame(fitTabs)).observe(tabsEl.parentElement);

function dirOf(text) {
  const m = String(text || '').match(/[A-Za-z\u0600-\u06FF]/);
  return m && /[\u0600-\u06FF]/.test(m[0]) ? 'rtl' : 'ltr';
}

function renderAddress() {
  if (!editing) {
    address.value = state.display || state.url || '';
    address.dir = dirOf(state.display || state.url || '');
  }
  const u = state.url || '';
  scheme.classList.remove('secure', 'insecure', 'none');
  if (!u) scheme.classList.add('none');
  else if (u.startsWith('https:')) scheme.classList.add('secure');
  else scheme.classList.add('insecure');
}

let updShownAt = 0;
let updCheckingTimer = null;

function arabicNum(n) {
  return String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
}

// The update shows itself: a small pill while it looks and downloads, and a red
// "ready" state you can click. Nothing appears for a check that finds nothing.
function renderUpdate() {
  const u = state.update || null;
  const status = u && u.status ? u.status : 'idle';
  const show = (text, opts) => {
    updPill.hidden = false;
    updPill.classList.toggle('ready', !!(opts && opts.ready));
    updText.textContent = text;
    const withTrack = !!(opts && typeof opts.percent === 'number');
    updTrack.hidden = !withTrack;
    if (withTrack) updBar.style.width = Math.max(2, Math.min(100, opts.percent)) + '%';
  };
  if (status === 'ready') {
    if (updCheckingTimer) { clearTimeout(updCheckingTimer); updCheckingTimer = null; }
    show('تحديث جاهز — أعد التشغيل', { ready: true });
    return;
  }
  if (status === 'downloading' || status === 'available') {
    if (updCheckingTimer) { clearTimeout(updCheckingTimer); updCheckingTimer = null; }
    show('بينزّل التحديث ' + arabicNum(u.percent || 0) + '٪', { percent: u.percent || 0 });
    return;
  }
  if (status === 'checking') {
    // a check that finishes in a blink should not flash a label
    if (!updPill.hidden) { show('بيدوّر على تحديث…', {}); return; }
    if (!updCheckingTimer) {
      updCheckingTimer = setTimeout(() => {
        updCheckingTimer = null;
        if (state.update && state.update.status === 'checking') show('بيدوّر على تحديث…', {});
      }, 1400);
    }
    return;
  }
  if (updCheckingTimer) { clearTimeout(updCheckingTimer); updCheckingTimer = null; }
  updPill.hidden = true;
  updPill.classList.remove('ready');
}

function render() {
  renderTabs();
  renderAddress();
  backBtn.disabled = !state.canBack;
  fwdBtn.disabled = !state.canForward;
  reloadBtn.classList.toggle('is-loading', !!state.loading);
  progress.classList.toggle('on', !!state.loading);

  star.classList.toggle('bookmarked', !!state.bookmarked);
  star.disabled = !state.url;
  renderExtActions(state.extActions || []);
  avatarBtn.textContent = state.profileName ? state.profileName.trim().slice(0, 1).toUpperCase() : 'nyx';
  shieldCount.textContent = String(state.blocked || 0);
  shield.classList.toggle('hot', (state.blocked || 0) > 0 && state.blockerOnSite);
  shield.classList.toggle('off', !state.blockerOnSite);
  sideBtn.classList.toggle('hot', !!state.sideOpen);
  if (state.banner) {
    bannerEl.hidden = false;
    bannerText.textContent = state.banner.text || '';
    const hasAction = state.banner.action === 'install' || state.banner.action === 'open-external';
    bannerBtn.hidden = !hasAction;
    if (state.banner.action === 'install') bannerBtn.textContent = 'أعد التشغيل';
    else if (state.banner.action === 'open-external') bannerBtn.textContent = 'افتح في كروم';
  } else {
    bannerEl.hidden = true;
  }

  renderUpdate();
  renderLock();
  const lite = state.mode === 'lite';
  const askBtn = document.getElementById('askNyx');
  const dlBtn = document.getElementById('dlBtn');
  if (askBtn) askBtn.hidden = lite;
  if (dlBtn) dlBtn.hidden = lite;
  if (sideBtn) sideBtn.hidden = lite;
  shield.title = state.blockerOnSite
    ? ('حجب ' + (state.blocked || 0) + ' على هذا الموقع')
    : 'الحجب متوقف على هذا الموقع';
}

function renderExtActions(list) {
  const sig = JSON.stringify(list.map((x) => x.id + x.name));
  if (extActionsEl.dataset.sig === sig) return;
  extActionsEl.dataset.sig = sig;
  extActionsEl.replaceChildren();
  for (const x of list) {
    const b = document.createElement('button');
    b.className = 'icon-btn';
    b.type = 'button';
    b.title = x.name;
    b.setAttribute('aria-label', x.name);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', EXT_ICONS[x.action] || 'M8 2.6l5.4 3.1v6.6L8 15.4 2.6 12.3V5.7z');
    svg.appendChild(path);
    b.appendChild(svg);
    b.addEventListener('click', () => send({ type: 'ext-run-from-bar', id: x.id }));
    extActionsEl.appendChild(b);
  }
}

/* --- lock screen --- */
const lockEl = document.getElementById('lock');
const lockForm = document.getElementById('lockForm');
const lockPass = document.getElementById('lockPass');
const lockErr = document.getElementById('lockErr');

function renderLock() {
  if (!lockEl) return;
  const on = !!state.locked;
  const wasHidden = lockEl.hidden;
  lockEl.hidden = !on;
  if (on && wasHidden) {
    lockErr.hidden = true;
    lockErr.textContent = '';
    setTimeout(() => { try { lockPass.focus(); } catch (_) {} }, 40);
  }
}

if (lockForm) {
  lockForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const pass = lockPass.value;
    if (!pass) { lockPass.focus(); return; }
    lockPass.value = '';
    send({ type: 'unlock', pass });
  });
}

if (window.browser.onLockFail) {
  window.browser.onLockFail((r) => {
    const card = lockEl.querySelector('.lock-card');
    lockErr.hidden = false;
    lockErr.textContent = r && r.wait
      ? ('استنى ' + r.wait + ' ثانية قبل ما تحاول تاني')
      : 'الباسورد غلط، جرّب تاني';
    if (card) { card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); }
    lockPass.focus();
  });
}

window.browser.onState((next) => { state = next; render(); });
window.browser.onFocusAddress(() => { address.focus(); address.select(); });

tabsEl.addEventListener('mousedown', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  const id = Number(tab.dataset.id);
  if (e.target.closest('.tab-close')) { send({ type: 'close-tab', id }); return; }
  if (id !== state.activeId) send({ type: 'select-tab', id });
});

tabsEl.addEventListener('auxclick', (e) => {
  const tab = e.target.closest('.tab');
  if (tab && e.button === 1) send({ type: 'close-tab', id: Number(tab.dataset.id) });
});

document.getElementById('newTab').addEventListener('click', () => send({ type: 'new-tab' }));
document.querySelectorAll('.wc').forEach((b) => b.addEventListener('click', () => send({ type: b.dataset.act })));

backBtn.addEventListener('click', () => send({ type: 'back' }));
fwdBtn.addEventListener('click', () => send({ type: 'forward' }));
reloadBtn.addEventListener('click', () => send({ type: state.loading ? 'stop' : 'reload' }));
star.addEventListener('click', () => send({ type: 'bookmark' }));
shield.addEventListener('click', () => send({ type: 'shield' }));
const extActionsEl = document.getElementById('extActions');
const EXT_ICONS = {
  'capture-full-page': 'M3.2 5.6V3.4h2.2M12.8 5.6V3.4h-2.2M3.2 10.4v2.2h2.2M12.8 10.4v2.2h-2.2M5.4 8a2.6 2.6 0 1 0 5.2 0 2.6 2.6 0 0 0-5.2 0z',
  'reading-mode': 'M3 3.4h4.2a2 2 0 0 1 2 2v7.2a1.6 1.6 0 0 0-1.6-1.6H3zM13 3.4H8.8a2 2 0 0 0-2 2v7.2a1.6 1.6 0 0 1 1.6-1.6H13z',
  'dark-mode': 'M9.6 2.6a5.6 5.6 0 1 0 3.8 9.6 4.6 4.6 0 0 1-3.8-9.6z'
};
const avatarBtn = document.getElementById('avatar');
const rectOf = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
document.getElementById('menu').addEventListener('click', () => send({ type: 'menu', rect: rectOf('menu') }));
const extBtn = document.getElementById('extBtn');
extBtn.addEventListener('click', () => send({ type: 'extensions' }));
document.getElementById('askNyx').addEventListener('click', () => send({ type: 'side' }));
avatarBtn.addEventListener('click', () => send({ type: 'profile', rect: rectOf('avatar') }));
const dlBtn = document.getElementById('dlBtn');
dlBtn.addEventListener('click', () => send({ type: 'video' }));
const sideBtn = document.getElementById('sideBtn');
sideBtn.addEventListener('click', () => send({ type: 'side' }));
bannerBtn.addEventListener('click', () => send({ type: (state.banner && state.banner.action === 'open-external') ? 'banner-open-external' : 'banner-install' }));
bannerClose.addEventListener('click', () => send({ type: 'banner-dismiss' }));
updPill.addEventListener('click', () => {
  if (state.update && state.update.status === 'ready') send({ type: 'banner-install' });
});

address.addEventListener('focus', () => { editing = true; requestAnimationFrame(() => address.select()); });
address.addEventListener('blur', () => { editing = false; renderAddress(); });
address.addEventListener('input', () => { address.dir = dirOf(address.value); });
address.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const text = address.value.trim();
    if (text) { send({ type: 'go', text }); address.blur(); }
  } else if (e.key === 'Escape') {
    e.preventDefault();
    address.blur();
  }
});

document.getElementById('omni').addEventListener('submit', (e) => e.preventDefault());

document.addEventListener('mousedown', (e) => {
  if (e.target.closest('#menu') || e.target.closest('#shield') || e.target.closest('#dlBtn') || e.target.closest('#sideBtn') || e.target.closest('#extBtn')) return;
  send({ type: 'panel-close' });
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); address.focus(); address.select(); }
});

render();
