'use strict';

const main = document.getElementById('main');
const siteEl = document.getElementById('site');

let view = null;
let showPreview = false;
let draft = '';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

const act = (msg) => window.side.act(msg);

function button(label, cls, onClick, opts) {
  const b = el('button', 'btn' + (cls ? ' ' + cls : ''), label);
  b.type = 'button';
  if (opts && opts.disabled) b.disabled = true;
  b.addEventListener('click', onClick);
  return b;
}

function head(title, hint) {
  const box = el('div');
  box.appendChild(el('h2', null, title));
  if (hint) box.appendChild(el('p', 'hint', hint));
  return box;
}

function renderNotConfigured(v) {
  main.appendChild(head('لسه مفيش مزوّد متظبط',
    'اللوحة بتشتغل بمزوّد ذكاء اصطناعي إنت اللي بتختاره (أي خدمة متوافقة مع OpenAI، أو موديل شغال عندك على الجهاز).'));
  const card = el('div', 'card');
  const p = el('p', 'hint', 'روح للإعدادات، حط رابط المزوّد واسم الموديل والمفتاح. المفتاح بيتخزن مشفّر على الجهاز، ومش بيتبعت لأي حتة غير المزوّد نفسه.');
  card.appendChild(p);
  const nyxLine = el('p', 'hint', 'لو معاك مفتاح nyx: الإعدادات ← «مساعد nyx» ← خانة «مفتاح nyx»، وبعدها اللوحة بتشتغل بيه من غير أي مزوّد تاني.');
  nyxLine.style.color = 'var(--text)';
  card.appendChild(nyxLine);
  card.appendChild(button('افتح الإعدادات', 'primary', () => act({ type: 'settings' })));
  main.appendChild(card);
  main.appendChild(el('div', 'foot', 'مفيش أي حاجة بتتقري من الصفحة قبل ما تضغط على زرار.'));
}

function renderIdle(v) {
  const card = el('div', 'card');
  card.appendChild(el('h2', null, 'الصفحة اللي قدامك'));
  const title = v.title || v.site || 'بدون عنوان';
  const p = el('p', 'hint', title);
  p.style.color = 'var(--text)';
  card.appendChild(p);
  const row = el('div', 'actions');
  row.appendChild(button('لخّص الصفحة', 'primary', () => act({ type: 'summarise' })));
  row.appendChild(button('ترجم الصفحة', null, () => act({ type: 'translate' })));
  card.appendChild(row);
  main.appendChild(card);
  main.appendChild(el('div', 'foot',
    'الصفحة بتتقري على جهازك وقت ما تضغط بس. مفيش قراءة في الخلفية ولا تلخيص تلقائي.'));
}

function renderPreview(v) {
  const m = v.meta || {};
  const disc = el('div', 'disclosure');
  const line = el('div');
  line.appendChild(document.createTextNode('هيتبعت '));
  line.appendChild(el('b', null, (m.chars || 0).toLocaleString('en-US') + ' حرف'));
  line.appendChild(document.createTextNode(' من الصفحة دي لـ '));
  line.appendChild(el('b', null, v.ai.host || 'المزوّد'));
  disc.appendChild(line);
  const sub = el('div');
  sub.style.color = 'var(--muted)';
  sub.style.fontSize = '11.5px';
  sub.style.marginTop = '4px';
  sub.textContent = 'مش بيتبعت أي حاجة تانية: لا كوكيز، ولا لينكات، ولا أي تبويب تاني.';
  disc.appendChild(sub);

  const det = el('details');
  const sum = el('summary', null, 'شوف النص اللي هيتبعت');
  det.appendChild(sum);
  det.appendChild(el('pre', 'preview', (v.preview || '') + (m.chars > 700 ? '\n…' : '')));
  disc.appendChild(det);
  main.appendChild(disc);

  const row = el('div', 'actions');
  row.appendChild(button('ابعت', 'primary', () => act({ type: 'send' })));
  row.appendChild(button('إلغاء', 'ghost', () => act({ type: 'cancel' })));
  main.appendChild(row);

  main.appendChild(el('div', 'foot', 'الموديل: ' + ((v.chat && v.chat.hasKey) ? 'nyx' : (v.ai.model || '—'))));
}

function renderLoading(v) {
  const card = el('div', 'card');
  const line = el('div');
  line.appendChild(el('span', 'spinner'));
  line.appendChild(document.createTextNode('بيشتغل…'));
  card.appendChild(line);
  card.appendChild(el('p', 'hint', 'المزوّد بيقرا النص ويرجّع الرد. لو خد وقت طويل، اقدر تقفل اللوحة.'));
  main.appendChild(card);
}


/* Read aloud with the browser's own engine. Arabic only: if the machine has no
   Arabic voice we say so instead of reading Arabic letters in an English voice. */
function arabicVoice() {
  try {
    const list = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
    return list.find((v) => /^ar/i.test(v.lang)) || null;
  } catch (_) { return null; }
}

function speak(text, btn) {
  if (!window.speechSynthesis) return;
  const v = arabicVoice();
  if (!v) {
    act({ type: 'voice-missing' });
    return;
  }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(String(text || '').slice(0, 4000));
  u.voice = v;
  u.lang = v.lang;
  u.rate = 0.98;
  u.onend = () => { if (btn) btn.textContent = 'اقرأ بصوت'; };
  if (btn) btn.textContent = 'بيقرا…';
  window.speechSynthesis.speak(u);
}

function renderDone(v) {
  const card = el('div', 'card');
  card.appendChild(el('h2', null, v.mode === 'translate' ? 'الترجمة' : 'الملخص'));
  card.appendChild(el('div', 'result', v.result));
  main.appendChild(card);
  const row = el('div', 'actions');
  row.appendChild(button('انسخ', null, () => act({ type: 'copy', text: v.result })));
  const spk = button('اقرأ بصوت', null, () => speak(v.result, spk));
  row.appendChild(spk);
  row.appendChild(button('ابدأ من جديد', 'ghost', () => act({ type: 'cancel' })));
  main.appendChild(row);
  if (window.speechSynthesis && !arabicVoice()) {
    const note = el('div', 'foot',
      'مفيش صوت عربي على الجهاز، فالقراءة بصوت مش هتشتغل. لإضافته في ويندوز: الإعدادات ← الوقت واللغة ← اللغة ← إضافة لغة ← العربية (مصر) ← علّم على «الكلام / Speech» ← ثبّت ← اقفل المتصفح وافتحه.');
    note.style.color = 'var(--text)';
    main.appendChild(note);
  }
  if (v.meta && v.meta.chars) {
    const det = el('details', 'sent');
    const sum = el('summary', null, 'النص اللي اتبعت (' + v.meta.chars.toLocaleString('en-US') + ' حرف)');
    det.appendChild(sum);
    const ex = el('pre', 'preview', (v.meta.excerpt || '') + (v.meta.chars > 280 ? '\n…' : ''));
    det.appendChild(ex);
    main.appendChild(det);
    main.appendChild(el('div', 'foot', 'اتبعت لـ ' + (v.ai.host || 'nyx') + (v.meta.shortened ? ' — بعد ما قصّرت النص تلقائيًا.' : '.')));
  }
}

function renderError(v) {
  const card = el('div', 'card');
  card.appendChild(el('h2', null, 'ماحصلش'));
  card.appendChild(el('div', 'error', v.error || 'خطأ غير معروف'));
  main.appendChild(card);
  const row = el('div', 'actions');
  if (v.pending || v.meta) row.appendChild(button('جرّب تاني', 'primary', () => act({ type: 'send' })));
  row.appendChild(button('ابدأ من جديد', 'ghost', () => act({ type: 'cancel' })));
  main.appendChild(row);
}

function renderKeyNeeded(v) {
  const card = el('div', 'card');
  card.appendChild(el('h2', null, 'محتاج مفتاح المزوّد'));
  card.appendChild(el('p', 'hint',
    'الجهاز ده مش بيوفّر تشفير نظام، فمش بنحفظ المفتاح على القرص هنا. اكتبه وهيشتغل للجلسة دي بس، وبيتمسح لما تقفل المتصفح.'));
  const input = el('input', 'keyfield');
  input.type = 'password';
  input.placeholder = 'sk-...';
  input.dir = 'ltr';
  const row = el('div', 'actions');
  row.appendChild(button('استخدم المفتاح', 'primary', () => {
    const val = input.value.trim();
    if (val) act({ type: 'session-key', value: val });
  }));
  card.appendChild(input);
  card.appendChild(row);
  main.appendChild(card);
  main.appendChild(el('div', 'foot', 'المزوّد: ' + (v.ai.host || '—') + ' · الموديل: ' + (v.ai.model || '—')));
}

let busyWatchdog = null;

function armBusyWatchdog(busy) {
  if (busyWatchdog) { clearTimeout(busyWatchdog); busyWatchdog = null; }
  if (!busy) return;
  busyWatchdog = setTimeout(() => {
    busyWatchdog = null;
    if (!view) return;
    const c = view.chat || {};
    if (!c.busy) return;
    view.chat = Object.assign({}, c, {
      busy: false,
      error: 'الطلب واقف من غير رد. اتأكد من النت وجرب تاني.'
    });
    act({ type: 'chat-unstick' });
    render(view);
  }, 95000);
}

function renderChat(v) {
  const c = v.chat || {};
  armBusyWatchdog(!!c.busy);
  const wrap = el('div', 'chat');

  if (!c.hasKey || c.keyNeeded) {
    const card = el('div', 'card');
    card.appendChild(el('h2', null, 'شات nyx'));
    card.appendChild(el('p', 'hint',
      'الشات بيشتغل بمفتاح nyx بتاعك. المفتاح بيتخزن مشفّر على الجهاز، ومش بيتبعت لحاجة غير nyx نفسها.'));
    const row = el('div', 'actions');
    row.appendChild(button('افتح الإعدادات وحط المفتاح', 'primary', () => act({ type: 'nyx-settings' })));
    card.appendChild(row);
    wrap.appendChild(card);
    if (c.error) wrap.appendChild(el('div', 'error', c.error));
    main.appendChild(wrap);
    return;
  }

  const top = el('div', 'chat-top');
  top.appendChild(el('span', 'balance', c.balance == null ? 'الرصيد: —' : 'الرصيد: ' + c.balance));
  if (c.lastCost != null) top.appendChild(el('span', 'mcost', 'آخر رد: -' + c.lastCost));
  top.appendChild(button('تحديث', 'ghost mini', () => act({ type: 'chat-balance' })));
  wrap.appendChild(top);

  const list = el('div', 'msgs');
  const msgs = c.messages || [];
  if (!msgs.length) {
    list.appendChild(el('p', 'hint', 'اسأل nyx أي حاجة. كل رد بيتصرف من رصيدك، والشات بيتحفظ على الجهاز ده بس.'));
  }
  for (const m of msgs) {
    const b = el('div', 'msg ' + (m.role === 'user' ? 'user' : 'model'));
    b.appendChild(el('div', 'txt', m.text || ''));
    if (m.role === 'model' && m.cost != null) b.appendChild(el('div', 'mcost', '-' + m.cost));
    if (m.unsent) b.appendChild(el('div', 'mcost', 'ماتبعتش'));
    list.appendChild(b);
  }
  wrap.appendChild(list);
  if (c.error) wrap.appendChild(el('div', 'error', c.error));

  const bar = el('div', 'chatbar');
  const input = el('textarea', 'chatinput');
  input.rows = 2;
  input.placeholder = 'اكتب رسالتك… (Enter يبعت)';
  input.value = draft;
  input.addEventListener('input', () => { draft = input.value; });
  const sendBtn = button(c.busy ? 'بيبعت…' : 'ابعت', 'primary', () => {
    const t = input.value.trim();
    if (!t || c.busy) return;
    draft = '';
    input.value = '';
    act({ type: 'chat-send', text: t });
  }, { disabled: !!c.busy });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendBtn.click(); }
  });
  bar.appendChild(input);
  bar.appendChild(sendBtn);
  wrap.appendChild(bar);

  const row = el('div', 'actions');
  row.appendChild(button('لخّص الصفحة', null, () => act({ type: 'summarise' })));
  row.appendChild(button('ترجم الصفحة', null, () => act({ type: 'translate' })));
  if (msgs.length) row.appendChild(button('امسح الشات', 'ghost', () => act({ type: 'chat-clear' })));
  wrap.appendChild(row);

  main.appendChild(wrap);
  list.scrollTop = list.scrollHeight;
  if (draft) input.focus();
}

if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = () => { if (view) render(view); };

function render(v) {
  view = v;
  siteEl.textContent = v.site || '';
  main.replaceChildren();
  const nyxReady = !!(v.chat && v.chat.hasKey);
  if (!nyxReady && (v.status === 'preview' || v.status === 'loading' || v.status === 'done' || v.status === 'error')) {
    if (!v.ai || !v.ai.endpoint || !v.ai.model) return renderNotConfigured(v);
    if (!v.ai.keyStored && !v.ai.sessionKey) return renderKeyNeeded(v);
  }
  if (v.status === 'preview') return renderPreview(v);
  if (v.status === 'loading') return renderLoading(v);
  if (v.status === 'done') return renderDone(v);
  if (v.status === 'error') return renderError(v);
  return renderChat(v);
}

document.getElementById('close').addEventListener('click', () => act({ type: 'close' }));
window.side.onPageChanged(render);
window.side.state().then(render);
