'use strict';

const call = (method, args) => window.nyx.call(method, args || {});

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return ''; }
}

function siteName(url) {
  const h = hostOf(url);
  if (!h) return '';
  const core = h.split('.').slice(-2)[0] || h;
  return core.charAt(0).toUpperCase() + core.slice(1);
}

/* Six sites, ranked by how often they show up in his history, one entry per host. */
function mostVisited(history) {
  const hits = new Map();
  for (const h of (history || [])) {
    if (!h || !h.url || !/^https?:/i.test(h.url)) continue;
    const host = hostOf(h.url);
    if (!host) continue;
    const cur = hits.get(host) || { host, n: 0, url: h.url, title: h.title || '' };
    cur.n += 1;
    if (h.url.length < cur.url.length) cur.url = h.url;
    if (!cur.title && h.title) cur.title = h.title;
    hits.set(host, cur);
  }
  return [...hits.values()].sort((a, b) => b.n - a.n).slice(0, 6);
}

function avatar(host) {
  const box = el('div', 'av');
  const letter = (host.replace(/^www\./, '')[0] || '?').toUpperCase();
  box.textContent = letter;
  const hue = (() => { let n = 0; for (const c of host) n = (n * 31 + c.charCodeAt(0)) % 360; return n; })();
  box.style.background = 'linear-gradient(135deg, hsl(' + hue + ' 24% 34%), hsl(' + hue + ' 26% 20%))';
  const img = document.createElement('img');
  img.alt = '';
  img.src = 'https://' + host + '/favicon.ico';
  img.addEventListener('load', () => { box.textContent = ''; box.appendChild(img); });
  img.addEventListener('error', () => {});
  return box;
}

function renderTiles(history) {
  const wrap = document.getElementById('tiles');
  const section = document.getElementById('sites');
  const picks = mostVisited(history);
  if (!picks.length) { section.hidden = true; return; }
  section.hidden = false;
  wrap.replaceChildren();
  picks.forEach((p, i) => {
    const b = el('button', 'tile');
    b.type = 'button';
    b.title = p.url;
    b.style.animationDelay = (i * 45) + 'ms';
    b.appendChild(avatar(p.host));
    b.appendChild(el('div', 'n', siteName(p.url)));
    b.addEventListener('click', () => call('open-url', { url: p.url }));
    wrap.appendChild(b);
  });
}

function arabicCount(n) {
  return String(n);
}

function paint(d) {
  const name = (d.settings && d.settings.profileName || '').trim();
  document.getElementById('greet').textContent = name ? ('أهلاً يا ' + name) : 'أهلاً بيك';
  document.getElementById('foot').textContent = 'Nyx Browser ' + d.version + ' · Chromium ' + d.chromium;

  const lite = d.settings && d.settings.mode === 'lite';
  const askCard = document.getElementById('askCard');
  const askPill = document.getElementById('askNyx');
  if (askCard) askCard.hidden = lite;
  if (askPill) askPill.hidden = lite;
  const resumeCount = (d.resume || {}).count || 0;
  const shown = (resumeCount ? 1 : 0) + 1 + (lite ? 0 : 1);
  const row = document.querySelector('.cards');
  row.classList.toggle('two', shown === 2);
  row.classList.toggle('one', shown <= 1);

  const marks = (d.bookmarks || []).filter((b) => b && b.url).length;
  document.getElementById('marksSub').textContent = marks ? (arabicCount(marks) + ' موقع') : 'مفيش مفضلة لسه';

  const resume = d.resume || { count: 0 };
  const rc = document.getElementById('resumeCard');
  document.querySelector('.cards').classList.toggle('two', !resume.count);
  if (resume.count) {
    rc.hidden = false;
    document.getElementById('resumeSub').textContent = arabicCount(resume.count) + ' تاب من آخر مرة';
  } else {
    rc.hidden = true;
  }

  renderTiles(d.history);
  document.getElementById('q').focus();
}

/* ------------------------------------------------------------ wiring */

document.getElementById('search').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = document.getElementById('q').value.trim();
  if (q) call('go', { text: q });
});
document.getElementById('askNyx').addEventListener('click', () => call('open-side'));
document.getElementById('askCard').addEventListener('click', () => call('open-side'));
document.getElementById('marksCard').addEventListener('click', () => call('open', { page: 'bookmarks' }));
document.getElementById('allSites').addEventListener('click', () => call('open', { page: 'history' }));
document.getElementById('resumeCard').addEventListener('click', () => call('resume:open'));

window.nyx.get().then(paint);
window.nyx.onData((d) => { if (d) paint(d); });
