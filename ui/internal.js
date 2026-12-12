'use strict';

const app = document.getElementById('app');
const nav = document.getElementById('nav');
let data = null;
let filter = '';

const ROUTES = [
  ['bookmarks', 'المفضلة'],
  ['history', 'السجل'],
  ['downloads', 'التنزيلات'],
  ['extensions', 'الإضافات'],
  ['shortcuts', 'الاختصارات'],
  ['settings', 'الإعدادات'],
  ['diag', 'التشخيص']
];

const call = (method, args) => window.nyx.call(method, args);

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function route() {
  const r = (location.hash || '').replace(/^#\/?/, '');
  return ROUTES.some(([id]) => id === r) ? r : 'bookmarks';
}

function renderNav() {
  const current = route();
  nav.replaceChildren();
  for (const [id, label] of ROUTES) {
    const b = el('button', id === current ? 'on' : null, label);
    b.type = 'button';
    b.addEventListener('click', () => { location.hash = '/' + id; });
    nav.appendChild(b);
  }
}

function when(ts) {
  try {
    return new Date(ts).toLocaleString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch (_) { return ''; }
}

function bytes(n) {
  if (!n && n !== 0) return '';
  const u = ['بايت', 'ك.ب', 'م.ب', 'ج.ب'];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return (i === 0 ? v : v.toFixed(1)) + ' ' + u[i];
}

function emptyBox(text) { return el('div', 'empty', text); }

/* ------------------------------------------------------------ bookmarks */

function renderBookmarks() {
  app.replaceChildren();
  app.appendChild(el('h1', null, 'المفضلة'));
  app.appendChild(el('p', 'sub', 'اضغط النجمة في شريط العنوان، أو Ctrl+D، لحفظ الصفحة هنا.'));

  const list = data.bookmarks;
  if (!list.length) { app.appendChild(emptyBox('لا يوجد شيء محفوظ بعد.')); return; }

  const wrap = el('div', 'list');
  for (const bm of list) {
    const row = el('div', 'row');
    const body = el('div', 'body');
    body.appendChild(el('div', 'title', bm.title || bm.url));
    body.appendChild(el('div', 'url', bm.url));
    row.appendChild(body);
    row.appendChild(el('div', 'meta', when(bm.ts)));

    const open = el('button', 'btn', 'افتح');
    open.type = 'button';
    open.addEventListener('click', () => call('open', { url: bm.url }));
    row.appendChild(open);

    const del = el('button', 'btn danger', 'حذف');
    del.type = 'button';
    del.addEventListener('click', () => call('bookmark:remove', { id: bm.id }));
    row.appendChild(del);

    wrap.appendChild(row);
  }
  app.appendChild(wrap);
}

/* -------------------------------------------------------------- history */

function renderHistory() {
  app.replaceChildren();
  app.appendChild(el('h1', null, 'السجل'));
  app.appendChild(el('p', 'sub', 'كل صفحة فتحتها، الأحدث أولًا. السجل محفوظ على جهازك فقط.'));

  const bar = el('div', 'toolbar2');
  const input = el('input', 'search');
  input.type = 'search';
  input.placeholder = 'ابحث في السجل';
  input.value = filter;
  input.addEventListener('input', () => { filter = input.value; renderList(); });
  bar.appendChild(input);

  const clear = el('button', 'btn danger', 'امسح السجل');
  clear.type = 'button';
  clear.addEventListener('click', () => call('history:clear'));
  bar.appendChild(clear);
  app.appendChild(bar);

  const holder = el('div');
  app.appendChild(holder);

  function renderList() {
    holder.replaceChildren();
    const q = filter.trim().toLowerCase();
    const items = data.history.filter((h) => !q || (h.title || '').toLowerCase().includes(q) || h.url.toLowerCase().includes(q));
    if (!items.length) { holder.appendChild(emptyBox(q ? 'لا نتائج.' : 'السجل فاضي.')); return; }
    const list = el('div', 'list');
    for (const h of items.slice(0, 400)) {
      const row = el('div', 'row');
      const body = el('div', 'body');
      body.appendChild(el('div', 'title', h.title || h.url));
      body.appendChild(el('div', 'url', h.url));
      row.appendChild(body);
      row.appendChild(el('div', 'meta', when(h.ts)));

      const open = el('button', 'btn', 'افتح');
      open.type = 'button';
      open.addEventListener('click', () => call('open', { url: h.url }));
      row.appendChild(open);

      const del = el('button', 'btn danger', 'حذف');
      del.type = 'button';
      del.addEventListener('click', () => call('history:remove', { ts: h.ts }));
      row.appendChild(del);
      list.appendChild(row);
    }
    holder.appendChild(list);
  }
  renderList();
}

/* ------------------------------------------------------------ downloads */

function renderDownloads() {
  app.replaceChildren();
  app.appendChild(el('h1', null, 'التنزيلات'));
  app.appendChild(el('p', 'sub', 'كل ملف نزّلته من المتصفح، وحالته الآن.'));

  const bar = el('div', 'toolbar2');
  const clear = el('button', 'btn danger', 'امسح القائمة');
  clear.type = 'button';
  clear.addEventListener('click', () => call('downloads:clear'));
  bar.appendChild(clear);
  app.appendChild(bar);

  const list = data.downloads;
  if (!list.length) { app.appendChild(emptyBox('لا تنزيلات بعد.')); return; }

  const wrap = el('div', 'list');
  for (const d of list) {
    const row = el('div', 'row');
    const body = el('div', 'body');
    body.appendChild(el('div', 'title', d.name));
    const pct = d.total ? Math.round((d.received / d.total) * 100) : 0;
    const state = d.state === 'completed' ? 'اكتمل' : d.state === 'progress' ? pct + '%' : 'فشل';
    body.appendChild(el('div', 'url', bytes(d.received) + (d.total ? ' من ' + bytes(d.total) : '') + ' · ' + state));
    row.appendChild(body);

    row.appendChild(el('span', 'tag ' + (d.state === 'completed' ? 'ok' : d.state === 'failed' ? 'bad' : ''), state));

    if (d.state === 'completed' && d.path) {
      const open = el('button', 'btn', 'افتح');
      open.type = 'button';
      open.addEventListener('click', () => call('downloads:open', { id: d.id }));
      row.appendChild(open);

      const reveal = el('button', 'btn', 'المجلد');
      reveal.type = 'button';
      reveal.addEventListener('click', () => call('downloads:reveal', { id: d.id }));
      row.appendChild(reveal);
    }
    wrap.appendChild(row);
  }
  app.appendChild(wrap);
}

/* ------------------------------------------------------------- settings */

function seg(options, currentValue, onPick) {
  const box = el('div', 'seg');
  for (const [value, label] of options) {
    const b = el('button', value === currentValue ? 'on' : null, label);
    b.type = 'button';
    b.addEventListener('click', () => onPick(value));
    box.appendChild(b);
  }
  return box;
}

function toggle(on, onPick) {
  const b = el('button', 'switch' + (on ? ' on' : ''));
  b.type = 'button';
  b.addEventListener('click', () => onPick(!on));
  return b;
}

function opt(label, hint, control) {
  const row = el('div', 'opt');
  const body = el('div');
  body.appendChild(el('div', 'label', label));
  if (hint) body.appendChild(el('div', 'hint', hint));
  row.appendChild(body);
  row.appendChild(control);
  return row;
}

function renderExtensions() {
  app.replaceChildren();
  app.appendChild(el('h1', null, 'الإضافات'));
  app.appendChild(el('p', 'sub', 'مكتبة nyx الداخلية: إضافات مبنية عندنا، بتتحمل بحزمة أو من فولدر، وبتتشغّل بضغطة. مفيش تركيب بضغطة من Chrome Web Store.'));

  const pending = el('div');
  pending.id = 'extPending';
  app.appendChild(pending);

  const add = el('div', 'card');
  add.appendChild(el('h2', null, 'تحميل إضافة'));
  const status = el('div', 'hint', '');

  const showPrompt = (info, install) => {
    pending.replaceChildren();
    if (!info || info.ok === false) {
      status.textContent = info && info.error ? 'مش صالحة: ' + info.error : 'مفيش حاجة اتختارت.';
      return;
    }
    const card = el('div', 'card');
    card.style.borderColor = '#3a2a2c';
    card.appendChild(el('h2', null, 'الإضافة دي عايزة:'));
    card.appendChild(el('div', 'label', info.name + ' · ' + info.version + (info.kind === 'nyx' ? ' · حزمة nyx' : ' · إضافة Chromium')));
    if (info.description) card.appendChild(el('div', 'hint', info.description));
    const list = el('div');
    list.style.margin = '8px 0';
    if (info.permissionText && info.permissionText.length) {
      for (const line of info.permissionText) list.appendChild(el('div', 'hint', '• ' + line));
    } else {
      list.appendChild(el('div', 'hint', '• مفيش صلاحيات مطلوبة'));
    }
    card.appendChild(list);
    if (info.sha256) card.appendChild(el('div', 'hint', 'البصمة (sha256): ' + info.sha256.slice(0, 32) + '…'));
    const row = el('div');
    row.style.display = 'flex';
    row.style.gap = '6px';
    const yes = el('button', 'btn primary', 'ثبّت');
    yes.type = 'button';
    yes.addEventListener('click', async () => {
      const res = await install(info);
      pending.replaceChildren();
      status.textContent = res && res.ok ? 'اتثبتت' + (res.updated ? ' واتحدّثت' : '') + '.' : 'فشل التثبيت: ' + ((res && res.error) || 'خطأ');
    });
    const no = el('button', 'btn ghost', 'إلغاء');
    no.type = 'button';
    no.addEventListener('click', () => { pending.replaceChildren(); status.textContent = ''; });
    row.appendChild(yes);
    row.appendChild(no);
    card.appendChild(row);
    pending.appendChild(card);
  };

  const fromFolder = el('button', 'btn', 'من فولدر…');
  fromFolder.type = 'button';
  fromFolder.addEventListener('click', async () => {
    status.textContent = 'بتفحص…';
    const info = await call('ext:inspect');
    status.textContent = '';
    if (info && info.canceled) return;
    showPrompt(info, () => call('ext:add', { dir: info.dir }));
  });

  const fromPkg = el('button', 'btn primary', 'حزمة nyx (.nyxext)…');
  fromPkg.type = 'button';
  fromPkg.addEventListener('click', async () => {
    status.textContent = 'بتفحص…';
    const info = await call('ext:inspect-pkg');
    status.textContent = '';
    if (info && info.canceled) return;
    showPrompt(info, () => call('ext:install-pkg', { file: info.file, sha256: info.sha256 }));
  });

  const btns = el('div');
  btns.style.display = 'flex';
  btns.style.gap = '6px';
  btns.appendChild(fromPkg);
  btns.appendChild(fromFolder);
  add.appendChild(opt('تحميل إضافة', 'بتشوف الصلاحيات قبل التثبيت', btns));
  add.appendChild(opt('', '', status));
  app.appendChild(add);

  const lib = data.library || [];
  const lcard = el('div', 'card');
  lcard.appendChild(el('h2', null, 'مكتبة nyx'));
  lcard.appendChild(el('div', 'hint', 'إضافات مبنية جوّه المتصفح. بتتثبت بضغطة، ومفيش حاجة بتتحمل من النت.'));
  if (!lib.length) lcard.appendChild(el('div', 'opt', 'المكتبة فاضية.'));
  for (const x of lib) {
    const row = el('div', 'opt');
    const body = el('div');
    body.appendChild(el('div', 'label', x.name + (x.version ? ' · ' + x.version : '')));
    if (x.description) body.appendChild(el('div', 'hint', x.description));
    body.appendChild(el('div', 'hint', x.permissionText && x.permissionText.length ? 'بياخد: ' + x.permissionText.join('، ') : 'مفيش صلاحيات'));
    row.appendChild(body);
    if (x.installed) {
      const ok = el('div', 'hint', 'مثبتة');
      ok.style.color = '#7ddc9a';
      row.appendChild(ok);
    } else {
      const b = el('button', 'btn primary', 'ثبّت');
      b.type = 'button';
      b.addEventListener('click', async () => {
        status.textContent = 'بتتثبت…';
        const r = await call('ext:install-pkg', { file: x.file, sha256: x.sha256 });
        status.textContent = r && r.ok ? 'اتثبتت «' + x.name + '».' : 'فشل: ' + ((r && r.error) || 'خطأ');
      });
      row.appendChild(b);
    }
    lcard.appendChild(row);
  }
  app.appendChild(lcard);

  const list = data.extensions || [];
  const card = el('div', 'card');
  card.appendChild(el('h2', null, 'المحمّلة (' + list.length + ')'));
  if (!list.length) {
    card.appendChild(el('div', 'opt', 'مفيش إضافات محمّلة.'));
  } else {
    for (const x of list) {
      const row = el('div', 'opt');
      const body = el('div');
      body.appendChild(el('div', 'label', x.name + (x.version ? ' · ' + x.version : '')));
      body.appendChild(el('div', 'hint', (x.kind === 'nyx' ? 'حزمة nyx' : 'إضافة Chromium') + (x.permissions && x.permissions.length ? ' · صلاحيات: ' + x.permissions.join(', ') : ' · بدون صلاحيات')));
      if (x.error) {
        const err = el('div', 'hint', 'مش شغالة: ' + x.error);
        err.style.color = '#ff9a9d';
        body.appendChild(err);
      }
      row.appendChild(body);
      const ctrls = el('div');
      ctrls.style.display = 'flex';
      ctrls.style.gap = '6px';
      ctrls.style.alignItems = 'center';
      if (x.kind === 'nyx' && x.action && x.action !== 'none') {
        const run = el('button', 'btn', 'شغّل');
        run.type = 'button';
        run.addEventListener('click', async () => {
          const res = await call('ext:run', { id: x.id });
          if (res && !res.ok) {
            const err = el('div', 'hint', res.error || 'فشل');
            err.style.color = '#ff9a9d';
            body.appendChild(err);
          }
        });
        ctrls.appendChild(run);
      }
      ctrls.appendChild(toggle(x.enabled, () => call('ext:toggle', { id: x.id })));
      const rm = el('button', 'btn', 'احذف');
      rm.type = 'button';
      rm.addEventListener('click', () => call('ext:remove', { id: x.id }));
      ctrls.appendChild(rm);
      row.appendChild(ctrls);
      card.appendChild(row);
    }
  }
  app.appendChild(card);

  app.appendChild(el('div', 'foot',
    'حزم nyx ملف واحد بصيغة .nyxext فيه المانيفست والملفات، والمتصفح بيتحقق من بصمة sha256 قبل ما يفكها. إضافات Chromium العادية بتتحمل من فولدر متفكوك.'));
}

function renderSettings() {
  app.replaceChildren();
  const s = data.settings;
  app.appendChild(el('h1', null, 'الإعدادات'));
  app.appendChild(el('p', 'sub', 'كل الإعدادات محفوظة على جهازك.'));

  const search = el('div', 'card');
  search.appendChild(el('h2', null, 'محرك البحث'));
  search.appendChild(opt('البحث من شريط العنوان', 'الكلام اللي تكتبه يروح للمحرك ده',
    seg(data.engines.map((e) => [e.id, e.label]), s.engine, (v) => call('settings:set', { patch: { engine: v } }))));
  app.appendChild(search);

  const modeCard = el('div', 'card');
  modeCard.appendChild(el('h2', null, 'نسخة المتصفح'));
  modeCard.appendChild(opt('Lite ولا Pro',
    'Lite بيشيل المساعد والتلخيص وتنزيل الفيديو، وبيخلي التابات تنوّم بعد ٥ دقايق بدل ٣٠. تنزيل الفيديو المحمي بيقف من التشغيل الجاي.',
    seg([['lite', 'Lite'], ['pro', 'Pro']], s.mode || 'pro', (v) => call('settings:set', { patch: { mode: v } }))));
  app.appendChild(modeCard);

  const look = el('div', 'card');
  look.appendChild(el('h2', null, 'المظهر'));
  look.appendChild(opt('ثيم المتصفح', 'غامق أو فاتح أو زي النظام',
    seg([['dark', 'غامق'], ['light', 'فاتح'], ['system', 'النظام']], s.theme, (v) => call('settings:set', { patch: { theme: v } }))));
  app.appendChild(look);

  const priv = el('div', 'card');
  priv.appendChild(el('h2', null, 'الخصوصية'));
  priv.appendChild(opt('مانع الإعلانات والمتتبعات',
    'قائمة ' + data.blocker.size + ' نطاق · محجوب في الجلسة: ' + data.blocker.total,
    toggle(s.blocker, (v) => call('settings:set', { patch: { blocker: v } }))));
  priv.appendChild(opt('طلب عدم التتبّع', 'يبعت DNT و Sec-GPC مع كل طلب',
    toggle(s.doNotTrack, (v) => call('settings:set', { patch: { doNotTrack: v } }))));
  priv.appendChild(opt('امسح بياناتي عند الإغلاق', 'الكوكيز والتخزين المؤقت',
    toggle(s.clearOnExit, (v) => call('settings:set', { patch: { clearOnExit: v } }))));
  const clear = el('button', 'btn danger', 'امسح بيانات التصفح الآن');
  clear.type = 'button';
  clear.addEventListener('click', () => call('data:clear'));
  priv.appendChild(opt('بيانات التصفح', 'الكوكيز والتخزين المؤقت والسجل', clear));
  app.appendChild(priv);

  const allow = el('div', 'card');
  allow.appendChild(el('h2', null, 'مواقع الحجب متوقف عليها'));
  if (!s.allowlist.length) {
    allow.appendChild(el('div', 'opt', 'لا يوجد. تقدر توقف الحجب لموقع من درع شريط العنوان.'));
  } else {
    for (const site of s.allowlist) {
      const row = el('div', 'opt');
      row.appendChild(el('div', 'label', site));
      const rm = el('button', 'btn', 'شغّل الحجب');
      rm.type = 'button';
      rm.addEventListener('click', () => call('settings:set', { patch: { allowlist: s.allowlist.filter((x) => x !== site) } }));
      row.appendChild(rm);
      allow.appendChild(row);
    }
  }
  app.appendChild(allow);

  const sess = el('div', 'card');
  sess.appendChild(el('h2', null, 'الجلسة'));
  sess.appendChild(opt('افتح تبويبات آخر جلسة', 'يرجع التبويبات اللي كانت مفتوحة',
    toggle(s.restoreSession, (v) => call('settings:set', { patch: { restoreSession: v } }))));
  app.appendChild(sess);

  const lock = el('div', 'card');
  lock.appendChild(el('h2', null, 'قفل المتصفح'));
  if (!data.lockOn) {
    lock.appendChild(opt('باسورد القفل', 'بيسألك عليه أول ما المتصفح يفتح، ومن القائمة كمان', el('span', 'val', 'مقفول: لأ')));
    const form = el('div', 'lockform');
    const pass = el('input', 'field');
    pass.type = 'password';
    pass.placeholder = 'اكتب باسورد (٤ حروف على الأقل)';
    pass.autocomplete = 'new-password';
    const pass2 = el('input', 'field');
    pass2.type = 'password';
    pass2.placeholder = 'اكتبه تاني';
    pass2.autocomplete = 'new-password';
    const save = el('button', 'btn', 'فعّل القفل');
    save.type = 'button';
    const msg = el('div', 'lockmsg');
    save.addEventListener('click', async () => {
      msg.textContent = '';
      if (pass.value.length < 4) { msg.textContent = 'الباسورد لازم ٤ حروف على الأقل'; return; }
      if (pass.value !== pass2.value) { msg.textContent = 'الباسوردين مش زي بعض'; return; }
      const r = await call('lock:set', { pass: pass.value });
      if (r && r.ok) { msg.textContent = 'اتقفل. هيتسأل عليه المرة الجاية.'; setTimeout(() => call('settings:set', { patch: {} }), 900); }
      else msg.textContent = (r && r.error) || 'مش اتقفل';
    });
    form.appendChild(pass);
    form.appendChild(pass2);
    form.appendChild(save);
    form.appendChild(msg);
    lock.appendChild(form);
  } else {
    lock.appendChild(opt('القفل شغّال', 'بيسألك على الباسورد عند الفتح ومن القائمة', (() => {
      const b = el('button', 'btn', 'اقفل دلوقتي');
      b.type = 'button';
      b.addEventListener('click', () => call('lock:now'));
      return b;
    })()));
    const form = el('div', 'lockform');
    const pass = el('input', 'field');
    pass.type = 'password';
    pass.placeholder = 'الباسورد الحالي';
    pass.autocomplete = 'current-password';
    const off = el('button', 'btn danger', 'اقفل القفل');
    off.type = 'button';
    const msg = el('div', 'lockmsg');
    off.addEventListener('click', async () => {
      const r = await call('lock:off', { pass: pass.value });
      msg.textContent = r && r.ok ? 'اتشال القفل.' : ((r && r.error) || 'مش اتشال');
      pass.value = '';
    });
    form.appendChild(pass);
    form.appendChild(off);
    form.appendChild(msg);
    lock.appendChild(form);
  }
  app.appendChild(lock);

  const upd = el('div', 'card');
  upd.appendChild(el('h2', null, 'التحديثات'));
  const u = data.update || {};
  const statusText = (() => {
    if (!u.packaged) return 'التحديث بيشتغل في النسخة المثبتة فقط';
    if (!u.configured) return 'التحديث مش متظبط في النسخة دي';
    if (u.status === 'ready') return 'تحديث ' + (u.version || '') + ' جاهز للتثبيت';
    if (u.status === 'downloading') return 'بينزّل ' + (u.percent || 0) + '%';
    if (u.status === 'checking') return 'بيدوّر على تحديث…';
    if (u.status === 'current') return 'أنت على آخر إصدار';
    if (u.status === 'error') return 'خطأ: ' + (u.message || '');
    return 'جاهز للتحقق';
  })();
  const statusCls = u.status === 'ready' || u.status === 'current' ? 'state ok' : u.status === 'error' ? 'state bad' : 'state';

  upd.appendChild(opt('الإصدار الحالي', 'الإصدار المثبّت على الجهاز', el('span', 'val', data.version || '—')));

  upd.appendChild(opt('تحقق عند فتح المتصفح', 'بيسأل على تحديث بعد ما يفتح بشوية',
    toggle(s.updateAuto, (v) => call('settings:set', { patch: { updateAuto: v } }))));

  const checkBtn = el('button', 'btn', 'تحقق الآن');
  checkBtn.type = 'button';
  checkBtn.addEventListener('click', () => call('update:check'));
  upd.appendChild(opt('الحالة', statusText, checkBtn));

  if (u.status === 'ready') {
    const installBtn = el('button', 'btn', 'أعد التشغيل والتثبيت');
    installBtn.type = 'button';
    installBtn.addEventListener('click', () => call('update:install'));
    upd.appendChild(opt('تثبيت التحديث', 'بيقفل المتصفح ويثبت النسخة الجديدة', installBtn));
  }
  app.appendChild(upd);


  const ai = el('div', 'card');
  ai.appendChild(el('h2', null, 'لوحة nyx (ذكاء اصطناعي)'));
  const a = data.ai || {};
  const nyx = el('div', 'card');
  nyx.appendChild(el('h2', null, 'شات nyx'));
  nyx.appendChild(el('p', 'hint',
    'الشات في لوحة nyx بيشتغل بمفتاح nyx بتاعك. المفتاح بيتصرف من رصيدك، وله حد شهري وحد للطلبات في الدقيقة. الشات نفسه بيتحفظ على الجهاز ده بس.'));

  const nKey = el('input', 'field');
  nKey.type = 'password';
  nKey.dir = 'ltr';
  nKey.placeholder = a.nyxKeyStored ? 'محفوظ — اكتب مفتاح جديد لو عايز تغيّره' : 'nyx_...';
  const nSave = el('button', 'btn', 'احفظ');
  nSave.type = 'button';
  const nTest = el('button', 'btn', 'اقرأ الرصيد');
  nTest.type = 'button';
  const nState = el('div', 'hint', '');
  nSave.addEventListener('click', async () => {
    const r = await call('nyx:key', { value: nKey.value });
    nKey.value = '';
    if (r && r.ok && r.session) nState.textContent = r.stored ? 'الجهاز ده مش بيوفر تشفير نظام، فالمفتاح شغال للجلسة دي بس وبيتمسح لما تقفل المتصفح.' : 'اتمسح.';
    else if (r && r.ok) nState.textContent = r.stored ? 'اتحفظ مشفّر على الجهاز.' : 'اتمسح.';
    else if (r && r.reason === 'no-encryption') nState.textContent = 'الجهاز ده مش بيوفر تشفير نظام، فمش هينفع نحفظ المفتاح بأمان هنا.';
    else nState.textContent = 'مقدرتش أحفظ المفتاح.';
  });
  nTest.addEventListener('click', async () => {
    nState.textContent = 'بيقرأ…';
    const r = await call('nyx:balance');
    if (r && r.ok) nState.textContent = r.balance == null ? 'المفتاح اشتغل، بس الخدمة مارجعتش رصيد في الرد.' : 'المفتاح شغال. الرصيد: ' + r.balance;
    else if (r && r.reason === 'no-key') nState.textContent = 'مفيش مفتاح محفوظ لسه.';
    else nState.textContent = (r && r.message) || 'مقدرتش أقرأ الرصيد.';
  });
  const nWrap = el('div');
  nWrap.style.display = 'flex';
  nWrap.style.gap = '6px';
  nWrap.appendChild(nSave);
  nWrap.appendChild(nTest);
  nyx.appendChild(opt('مفتاح nyx', 'بتعمله من صفحة nyx → مفاتيح API. بيتخزن مشفّر بمفتاح النظام (DPAPI على ويندوز)، ومفيش نسخة نصية على القرص.', nKey));
  nyx.appendChild(opt('', '', nWrap));
  nyx.appendChild(opt('حالة المفتاح',
    (a.nyxKeyStored ? 'محفوظ ومشفّر.' : 'مفيش مفتاح محفوظ.') + (a.encrypted ? '' : ' (تشفير النظام مش متاح على الجهاز ده)'),
    nState));
  app.appendChild(nyx);
  ai.appendChild(el('p', 'hint',
    'اللوحة بتلخص أو تترجم الصفحة اللي إنت عليها، بس لما تضغط بنفسك. النص بيتبعت للمزوّد اللي تحدده هنا، ومفيش حاجة بتتبعت في الخلفية.'));

  const endInput = el('input', 'field');
  endInput.type = 'url';
  endInput.placeholder = 'https://api.openai.com/v1';
  endInput.value = a.endpoint || '';
  endInput.dir = 'ltr';
  endInput.addEventListener('change', () => call('settings:set', { patch: { aiEndpoint: endInput.value.trim() } }));
  ai.appendChild(opt('رابط المزوّد', 'أي خدمة متوافقة مع OpenAI، أو localhost لموديل على جهازك', endInput));

  const modelInput = el('input', 'field');
  modelInput.type = 'text';
  modelInput.placeholder = 'gpt-4o-mini';
  modelInput.value = a.model || '';
  modelInput.dir = 'ltr';
  modelInput.addEventListener('change', () => call('settings:set', { patch: { aiModel: modelInput.value.trim() } }));
  ai.appendChild(opt('اسم الموديل', 'الموديل اللي هيشتغل على التلخيص والترجمة', modelInput));

  const langInput = el('input', 'field');
  langInput.type = 'text';
  langInput.placeholder = 'العربية';
  langInput.value = a.language || '';
  langInput.addEventListener('change', () => call('settings:set', { patch: { aiLanguage: langInput.value.trim() || 'العربية' } }));
  ai.appendChild(opt('لغة الترجمة', 'الترجمة بتطلع باللغة دي', langInput));

  const keyInput = el('input', 'field');
  keyInput.type = 'password';
  keyInput.placeholder = a.keyStored ? 'محفوظ — اكتب مفتاح جديد لو عايز تغيّره' : 'sk-...';
  keyInput.dir = 'ltr';
  const keyBtn = el('button', 'btn', 'احفظ');
  keyBtn.type = 'button';
  const keyState = el('div', 'hint', '');
  keyBtn.addEventListener('click', async () => {
    const res = await call('ai:key', { value: keyInput.value });
    keyInput.value = '';
    if (res && res.ok) keyState.textContent = res.stored ? 'اتحفظ مشفّر على الجهاز.' : 'اتمسح.';
    else if (res && res.reason === 'no-encryption') keyState.textContent = 'الجهاز ده مش بيوفر تشفير نظام، فمش هينفع نحفظ المفتاح بأمان هنا.';
    else keyState.textContent = 'مقدرتش أحفظ المفتاح.';
  });
  const keyWrap = el('div');
  keyWrap.style.display = 'flex';
  keyWrap.style.gap = '6px';
  keyWrap.appendChild(keyBtn);
  ai.appendChild(opt('مفتاح الـ API', 'بيتخزن مشفّر بمفتاح النظام (DPAPI على ويندوز). مفيش نسخة نصية على القرص.', keyInput));
  ai.appendChild(opt('', '', keyWrap));
  ai.appendChild(opt('حالة المفتاح',
    (a.keyStored ? 'محفوظ ومشفّر.' : 'مفيش مفتاح محفوظ.') + (a.encrypted ? '' : ' (تشفير النظام مش متاح على الجهاز ده)'),
    keyState));
  app.appendChild(ai);

  const adv = el('div', 'card');
  adv.appendChild(el('h2', null, 'متقدم'));
  adv.appendChild(opt('أدوات المطوّر', 'بتضيف عنصر "فحص" في قائمة الزر الأيمن، وبتفتح أدوات المطوّر',
    toggle(s.devtools, (v) => call('settings:set', { patch: { devtools: v } }))));
  app.appendChild(adv);

  app.appendChild(el('div', 'foot',
    'Nyx Browser ' + data.version + ' · Chromium ' + data.chromium + ' · Electron ' + data.electron));

  buildSettingsShell();
}

/* --- two-pane shell: section sidebar + content, search across the top --- */

const SET_SECTIONS = [
  ['privacy', 'الخصوصية والأمان', ['الخصوصية', 'مواقع الحجب متوقف عليها']],
  ['ai', 'الذكاء الاصطناعي', ['شات nyx', 'لوحة nyx (ذكاء اصطناعي)']],
  ['appearance', 'المظهر', ['المظهر']],
  ['search', 'محرك البحث', ['محرك البحث']],
  ['startup', 'عند البدء', ['الجلسة']],
  ['system', 'النظام', ['التحديثات', 'متقدم']]
];

function buildSettingsShell() {
  const cards = [...app.querySelectorAll(':scope > .card')];
  const foot = app.querySelector(':scope > .foot');
  const byTitle = new Map();
  for (const c of cards) {
    const h = c.querySelector('h2');
    if (h) byTitle.set(h.textContent.trim(), c);
  }

  const bar = el('div', 'set-bar');
  const box = el('input', 'field');
  box.type = 'search';
  box.placeholder = 'ابحث في الإعدادات';
  bar.appendChild(box);

  const shell = el('div', 'settings');
  const nav = el('aside', 'set-nav');
  const body = el('div', 'set-body');
  const groups = new Map();
  const buttons = new Map();

  for (const [id, label, titles] of SET_SECTIONS) {
    const b = el('button', 'set-item', label);
    b.type = 'button';
    b.addEventListener('click', () => { box.value = ''; show(id); });
    nav.appendChild(b);
    buttons.set(id, b);
    const g = el('div', 'set-group');
    for (const t of titles) {
      const c = byTitle.get(t);
      if (c) g.appendChild(c);
    }
    body.appendChild(g);
    groups.set(id, g);
  }

  function show(id) {
    for (const [k, g] of groups) g.classList.toggle('on', k === id);
    for (const [k, b] of buttons) b.classList.toggle('on', k === id);
  }

  box.addEventListener('input', () => {
    const q = box.value.trim();
    if (!q) { show(SET_SECTIONS[0][0]); return; }
    for (const g of groups.values()) g.classList.add('on');
    for (const b of buttons.values()) b.classList.remove('on');
    for (const c of cards) {
      let any = false;
      for (const row of c.querySelectorAll('.opt, .label')) {
        const hit = row.textContent.includes(q);
        row.style.display = hit ? '' : 'none';
        if (hit) any = true;
      }
      c.style.display = any ? '' : 'none';
    }
    for (const g of groups.values()) {
      const visible = [...g.querySelectorAll('.card')].some((c) => c.style.display !== 'none');
      g.style.display = visible ? '' : 'none';
    }
  });

  app.appendChild(bar);
  app.appendChild(shell);
  shell.appendChild(nav);
  shell.appendChild(body);
  if (foot) app.appendChild(foot);
  show(SET_SECTIONS[0][0]);
}

/* ------------------------------------------------------------ shortcuts */

const SHORTCUTS = [
  ['عام', [
    ['تبويب جديد', 'Ctrl+T'],
    ['قفل التبويب', 'Ctrl+W'],
    ['إرجاع تبويب مقفول', 'Ctrl+Shift+T'],
    ['التبديل بين التبويبات', 'Ctrl+Tab'],
    ['التبديل للخلف', 'Ctrl+Shift+Tab'],
    ['التبويب الأول حتى التامن', 'Ctrl+1 … Ctrl+8'],
    ['آخر تبويب', 'Ctrl+9'],
    ['القائمة', 'Alt+F']
  ]],
  ['التصفح', [
    ['إعادة تحميل', 'Ctrl+R'],
    ['إعادة تحميل', 'F5'],
    ['إعادة تحميل كاملة (تتجاهل الكاش)', 'Ctrl+Shift+R'],
    ['رجوع', 'Alt+←'],
    ['تقدّم', 'Alt+→'],
    ['إيقاف التحميل (وقت التحميل بس)', 'Esc'],
    ['شريط العنوان', 'Ctrl+L'],
    ['شريط العنوان', 'Alt+D'],
    ['بحث من شريط العنوان', 'Ctrl+K']
  ]],
  ['الصفحة', [
    ['إضافة للمفضلة', 'Ctrl+D'],
    ['حفظ الصفحة باسم', 'Ctrl+S'],
    ['طباعة', 'Ctrl+P'],
    ['عرض مصدر الصفحة', 'Ctrl+U'],
    ['تكبير', 'Ctrl+ +'],
    ['تصغير', 'Ctrl+−'],
    ['الحجم الأصلي', 'Ctrl+0'],
    ['ملء الشاشة', 'F11'],
    ['أدوات المطوّر', 'Ctrl+Shift+I'],
    ['أدوات المطوّر', 'F12'],
    ['لوحة nyx', 'Ctrl+Shift+S']
  ]],
  ['الأماكن', [
    ['السجل', 'Ctrl+H'],
    ['التنزيلات', 'Ctrl+J'],
    ['المفضلة', 'Ctrl+Shift+O'],
    ['الإعدادات', 'Ctrl+,']
  ]]
];

const NOT_BUILT = [
  ['دوّر في الصفحة', 'Ctrl+F', 'مش متبني في النسخة دي، والضغط بيوريك تنبيه صريح.'],
  ['شريط المفضلة', 'Ctrl+Shift+B', 'مش متبني في النسخة دي، والضغط بيوريك تنبيه صريح.'],
  ['مسح بيانات التصفح', 'Ctrl+Shift+Del', 'مش متبني في النسخة دي، والضغط بيوريك تنبيه صريح.'],
  ['نافذة متخفية', 'Ctrl+Shift+N', 'مش متاح. المفتاح مش مربوط خالص، وبيوصل للصفحة زي أي مفتاح تاني.']
];

function renderShortcuts() {
  app.replaceChildren();
  app.appendChild(el('h1', null, 'الاختصارات'));
  app.appendChild(el('p', 'sub', 'نفس اختصارات كروم تقريبًا. اللي لسه مش متبني مكتوب تحته بصراحة.'));

  for (const [group, rows] of SHORTCUTS) {
    const card = el('div', 'card');
    card.appendChild(el('h2', null, group));
    for (const [name, keys] of rows) {
      const k = el('span', 'kbd', keys);
      card.appendChild(opt(name, '', k));
    }
    app.appendChild(card);
  }

  const nb = el('div', 'card');
  nb.appendChild(el('h2', null, 'لسه مش متبني'));
  for (const [name, keys, note] of NOT_BUILT) {
    const k = el('span', 'kbd', keys);
    nb.appendChild(opt(name, note, k));
  }
  app.appendChild(nb);
}

/* ------------------------------------------------------------ diagnostics */

function renderDiagnostics() {
  app.replaceChildren();
  try { renderDiagnosticsBody(); } catch (e) { app.appendChild(el('div', 'empty', 'خطأ: ' + (e && e.message))); }
}

function renderDiagnosticsBody() {
  app.appendChild(el('p', 'sub', 'دي نفس الحاجات اللي المواقع بتشوفها عن المتصفح. لو موقع رفض يفتح، صوّر الصفحة دي وابعتها.'));
  const rows = [];
  const add = (k, v) => rows.push([k, v == null ? '—' : String(v)]);
  add('User agent', navigator.userAgent);
  add('Client hints brands', navigator.userAgentData ? navigator.userAgentData.brands.map((b) => b.brand + ' ' + b.version).join(' · ') : 'مش متاح');
  add('Platform', navigator.platform);
  add('Vendor', navigator.vendor);
  add('navigator.webdriver', navigator.webdriver);
  add('اللغات', (navigator.languages || []).join(', '));
  add('أنوية المعالج', navigator.hardwareConcurrency);
  add('ذاكرة الجهاز', navigator.deviceMemory);
  add('عدد الإضافات', navigator.plugins.length);
  add('عدد MIME', navigator.mimeTypes.length);
  add('عارض PDF', navigator.pdfViewerEnabled);
  add('نقاط اللمس', navigator.maxTouchPoints);
  add('window.chrome', window.chrome ? (Object.keys(window.chrome).join(', ') || 'فاضي') : 'مش موجود');
  add('process / require', typeof window.process + ' / ' + typeof window.require);
  add('حالة الإشعارات', typeof Notification !== 'undefined' ? Notification.permission : '—');
  add('H.264', document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
  add('AAC', document.createElement('audio').canPlayType('audio/mp4; codecs="mp4a.40.2"'));
  add('EME API', typeof navigator.requestMediaKeySystemAccess === 'function' ? 'موجود' : 'مش موجود');
  try {
    const c = document.createElement('canvas').getContext('webgl');
    if (c) {
      const d = c.getExtension('WEBGL_debug_renderer_info');
      add('GPU vendor', d ? c.getParameter(d.UNMASKED_VENDOR_WEBGL) : '—');
      add('GPU renderer', d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : '—');
    } else add('WebGL', 'مش متاح');
  } catch (_) { add('WebGL', 'خطأ'); }
  add('الشاشة', screen.width + '×' + screen.height + ' @' + window.devicePixelRatio + 'x');
  add('المنطقة الزمنية', Intl.DateTimeFormat().resolvedOptions().timeZone);
  add('إصدار nyx', (data && (data.version || data.appVersion)) || '—');

  const card = el('div', 'card');
  card.appendChild(el('h2', null, 'بصمة المتصفح'));
  for (const [k, v] of rows) {
    const row = el('div', 'opt');
    const body = el('div');
    body.appendChild(el('div', 'label', k));
    body.appendChild(el('div', 'hint', v));
    row.appendChild(body);
    card.appendChild(row);
  }
  app.appendChild(card);
}

/* ------------------------------------------------------------------ run */

function render() {
  if (!data) return;
  renderNav();
  const label = (ROUTES.find(([id]) => id === route()) || [null, 'nyx'])[1];
  document.title = label + ' — nyx';
  const r = route();
  if (r === 'extensions') renderExtensions();
  else if (r === 'bookmarks') renderBookmarks();
  else if (r === 'history') renderHistory();
  else if (r === 'downloads') renderDownloads();
  else if (r === 'shortcuts') renderShortcuts();
  else if (r === 'diag') renderDiagnostics();
  else renderSettings();
}

window.addEventListener('hashchange', render);
window.nyx.onData((next) => { data = next; render(); });
window.nyx.get().then((d) => { data = d; render(); });
