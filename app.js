/* Deutsch in 2 Minuten: a tiny offline-first micro-learning app. No build step. */
'use strict';

const $app = document.getElementById('app');
const DAY = 864e5;
const INTERVALS = [0, 1, 3, 7, 14, 30, 60, 120]; // days per SRS box
const SKILLS = ['wb', 'lesen', 'hoeren', 'telc', 'schreiben', 'sprechen', 'party']; // hb1 (Goethe-format Hören) is out while the telc exam is the goal
const STATES = { '': 'Noch nicht gewählt', BW: 'Baden-Württemberg', BY: 'Bayern', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen', HH: 'Hamburg', HE: 'Hessen', MV: 'Mecklenburg-Vorpommern', NI: 'Niedersachsen', NW: 'Nordrhein-Westfalen', RP: 'Rheinland-Pfalz', SL: 'Saarland', SN: 'Sachsen', ST: 'Sachsen-Anhalt', SH: 'Schleswig-Holstein', TH: 'Thüringen' };
const TYPE_LABEL = { vocab: 'Wortschatz', decode: 'Entschlüsseln', lid: 'Leben in Deutschland', lesen: 'Lesen', hoeren: 'Hören', schreiben: 'Schreiben', sprechen: 'Sprechen', party: 'Party-Hören', wb: 'Arbeitsheft', hb1: 'Hören (Prüfung)', telc: 'telc B1', sd: 'Mini-Schreiben' };

let DATA = null;
let S = load();
let session = null;

/* ---------- storage ---------- */
function load() {
  const def = { srs: {}, decks: [], streak: { last: '', n: 0 }, days: {}, seen: {}, settings: { state: 'BY', mix: 6, rate: 0.95, week: 1, focus: 'b1', b1Date: '', lidDate: '' } };
  try { const s = JSON.parse(localStorage.getItem('d2m') || '{}'); return { ...def, ...s, settings: { ...def.settings, ...(s.settings || {}) } }; }
  catch { return def; }
}
function save() { localStorage.setItem('d2m', JSON.stringify(S)); }
const today = () => new Date().toLocaleDateString('sv'); // YYYY-MM-DD local

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pickRandom = a => a[Math.floor(Math.random() * a.length)];
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2200); }

/* ---------- CEFR levels ---------- */
/* Every built-in word and grammar topic carries lv (A1 … C1). Words found in the official
   Goethe A1/A2/B1 word lists also carry gl:1. Up to B1 = exam material; B2/C1 = beyond the exam. */
const LV_RANK = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };
const isExam = x => !x.lv || LV_RANK[x.lv] <= 3; // own Quizlet cards (no level) count as exam material
const lvBadge = lv => lv ? `<span class="lv ${LV_RANK[lv] <= 3 ? 'lv-ok' : 'lv-up'}">${lv}</span>` : '';
const b1Focus = () => S.settings.focus !== 'all';
/* order for new cards: in B1 focus, exam-level words first; the curated weekly words before the long
   B1-Wortliste deck; the current week's words first */
const freshRank = x => (b1Focus() && !isExam(x) ? 100 : 0) + (x.deck === 'B1-Wortliste' ? 10 : 0) - (x.wk === S.settings.week ? 1 : 0) - (x.deck === 'Redemittel Brief' ? 5 : 0); // letter phrases first until the telc exam
const freshOrder = (a, b) => freshRank(a) - freshRank(b);
const daysUntil = d => d ? Math.ceil((new Date(d + 'T09:00') - Date.now()) / DAY) : null;

/* ---------- speech ---------- */
let deVoice = null;
/* Prefer the most natural German voices the device has (iOS "Premium"/"Enhanced",
   Edge/Chrome "Natural"/"Online"/Google). */
function voiceScore(v) {
  let sc = 0;
  if (/de-DE/i.test(v.lang)) sc += 2;
  if (/(premium|enhanced|natural|neural|online)/i.test(v.name)) sc += 6;
  if (/google/i.test(v.name)) sc += 3;
  if (/(Anna|Helena|Petra|Markus|Yannick|Katja|Conrad|Amala|Florian|Seraphina)/.test(v.name)) sc += 1;
  if (/(eloquence|grandma|grandpa|shelley|sandy|rocko|reed|flo|eddy)/i.test(v.name)) sc -= 5;
  return sc;
}
let deVoices = [];
function pickVoice() {
  deVoices = speechSynthesis.getVoices().filter(v => /^de(-|_|$)/i.test(v.lang)).sort((a, b) => voiceScore(b) - voiceScore(a));
  deVoice = deVoices[0] || null;
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function say(text, rate) {
  if (!('speechSynthesis' in window)) return toast('Sprachausgabe nicht verfügbar');
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE'; if (deVoice) u.voice = deVoice; u.rate = rate || S.settings.rate;
  speechSynthesis.speak(u);
}
const Recog = window.SpeechRecognition || window.webkitSpeechRecognition;

/* ---------- SRS ---------- */
function srsGet(k) { return S.srs[k]; }
/* "Wiederholen" rounds: practising a word that isn't due yet. Nochmal resets it like a normal
   review; Gut/Leicht only note that you saw it, so the spacing schedule isn't pushed ahead. */
function practiceGrade(k, g) {
  if (g === 0) return grade(k, 0);
  const r = S.srs[k]; if (r) { r.l = Date.now(); r.pr = (r.pr || 0) + 1; save(); }
}
function isDue(k, now = Date.now()) { const r = S.srs[k]; return r && r.d <= now; }
function grade(k, g) { // g: 0 again, 1 good, 2 easy
  const fresh = !S.srs[k] || S.srs[k].lr;
  const r = S.srs[k] || { b: 0, d: 0 };
  if (g === 0) r.b = 1; else r.b = Math.min(INTERVALS.length - 1, r.b + g);
  r.d = g === 0 ? Date.now() + 10 * 60e3 : Date.now() + INTERVALS[r.b] * DAY - 3 * 3600e3;
  /* learning step: a new word (or one you just missed) answered "Gut" comes back once more
     later the same day (in about an hour) before it moves on to tomorrow */
  if (g === 1 && fresh && !r.lr) { r.b = 0; r.lr = 1; r.d = Date.now() + 3600e3; }
  else if (g === 1 && r.lr) { r.b = 1; delete r.lr; r.d = Date.now() + INTERVALS[1] * DAY - 3 * 3600e3; }
  else if (g === 0) r.lr = 1; else delete r.lr;
  r.l = Date.now();
  S.srs[k] = r; save();
}
/* ---------- missed words come back 30–50 cards later ----------
   S.vc counts every word card you grade. Nochmal puts the word in S.later with a slot
   30–50 cards ahead (random). Until then it is held back from normal rounds; when its slot
   comes up (in any word round, review round or mix, even days later) it is slipped into the
   queue. If you were away for 6+ hours it comes back at the start of the next round. */
const LATER_MIN = 30, LATER_MAX = 50, LATER_PER_ROUND = 3, LATER_STALE = 6 * 3600e3;
const heldBack = k => !!(S.later && S.later[k]);
function scheduleLater(k) {
  (S.later ||= {})[k] = { at: (S.vc || 0) + LATER_MIN + Math.floor(Math.random() * (LATER_MAX - LATER_MIN + 1)), t: Date.now() };
}
function laterDue(now = Date.now()) {
  const L = S.later || {};
  return Object.keys(L).filter(k => L[k].at <= (S.vc || 0) || now - L[k].t > LATER_STALE).sort((a, b) => L[a].at - L[b].at);
}
/* before showing the next card: slip in a missed word whose slot has come */
function slipInLater() {
  if (!session || session.test || session.lesson || !['vocab', 'review', 'mix'].includes(session.kind)) return;
  if ((session.ins || 0) >= LATER_PER_ROUND) return;
  const ahead = new Set(session.q.slice(session.pos).filter(x => x.t === 'vocab').map(x => x.c.k));
  const pool = new Map(vocabPool().map(c => [c.k, c]));
  for (const k of laterDue()) {
    if (ahead.has(k)) continue;
    const c = pool.get(k);
    if (!c) { delete S.later[k]; save(); continue; } // deck switched off or removed
    session.q.splice(session.pos, 0, { t: 'vocab', c, lt: 1 });
    session.ins = (session.ins || 0) + 1;
    return;
  }
}
/* after grading a word card */
function trackLater(k, g, fromLater) {
  S.vc = (S.vc || 0) + 1;
  if (g === 0) scheduleLater(k);           // missed (again): new slot 30–50 cards ahead
  else if (fromLater) delete S.later[k];   // came back at its slot and you knew it: done
  save();
}

/* choose n keys from a pool: due first (oldest due), then new ones */
function choose(pool, n, keyOf) {
  const now = Date.now();
  const due = pool.filter(x => isDue(keyOf(x), now)).sort((a, b) => S.srs[keyOf(a)].d - S.srs[keyOf(b)].d);
  const fresh = shuffle(pool.filter(x => !srsGet(keyOf(x)))).sort(freshOrder);
  return [...due, ...fresh].slice(0, n);
}

/* Balanced round of exactly n: due reviews first, but always some new words
   (about a third) so you keep progressing, and if there is room, a few
   already-known cards you haven't seen for the longest time. */
function balanced(pool, n, keyOf) {
  const now = Date.now();
  const due = pool.filter(x => isDue(keyOf(x), now)).sort((a, b) => S.srs[keyOf(a)].d - S.srs[keyOf(b)].d);
  const fresh = shuffle(pool.filter(x => !srsGet(keyOf(x)))).sort(freshOrder);
  const known = pool.filter(x => { const r = srsGet(keyOf(x)); return r && r.d > now; })
    .sort((a, b) => (b1Focus() ? isExam(b) - isExam(a) : 0) || (S.srs[keyOf(a)].l || 0) - (S.srs[keyOf(b)].l || 0));
  const minReview = Math.min(Math.ceil(n * 0.2), due.length + known.length); // always some review
  const nNew = Math.min(fresh.length, Math.max(Math.ceil(n * 0.3), n - due.length), n - minReview);
  const out = [...due.slice(0, n - nNew), ...fresh.slice(0, nNew)];
  out.push(...known.slice(0, n - out.length));
  out.push(...fresh.slice(nNew, nNew + n - out.length)); // pool too small: more new
  return shuffle(out);
}

/* ---------- content pools ---------- */
const inWeek = x => !x.wk || x.wk <= S.settings.week;
/* prefer the current week's new items, then earlier weeks */
const weekFirst = (a, b) => ((b.wk === S.settings.week) - (a.wk === S.settings.week));
function vocabPool() {
  const builtIn = DATA.vocab.map(c => ({ ...c, k: 'v:' + c.w }));
  const mine = S.decks.filter(d => d.on !== false).flatMap(d => d.cards.map((c, i) => ({ ...c, k: `u:${d.id}:${i}`, deck: d.name })));
  return [...mine, ...builtIn].filter(inWeek);
}
const decodePool = () => DATA.decode.filter(inWeek).map(c => ({ ...c, k: 'd:' + c.w }));
const lidPool = () => DATA.lid.filter(q => !q.s || q.s === S.settings.state).map(q => ({ ...q, k: 'l:' + q.id }));
function leastSeen(kind, list) {
  const seen = S.seen[kind] || {};
  // exam-format texts (Lesen, Hören-Prüfung) always use the whole pool so they keep rotating
  const anyWeek = kind === 'lesen' || kind === 'hb1';
  let ids = list.map((_, i) => i).filter(i => anyWeek || inWeek(list[i]));
  if (!ids.length) ids = list.map((_, i) => i);
  const cur = anyWeek ? [] : ids.filter(i => list[i].wk === S.settings.week);
  const minOf = arr => Math.min(...arr.map(i => seen[i] || 0));
  // current week's tasks first until each has been seen once
  if (cur.length && minOf(cur) === 0) ids = cur;
  const min = minOf(ids);
  const idx = pickRandom(ids.filter(i => (seen[i] || 0) === min));
  return { i: idx, item: list[idx] };
}
function markSeen(kind, i) { (S.seen[kind] ||= {})[i] = ((S.seen[kind] || {})[i] || 0) + 1; save(); }
const MIX_SKILLS = SKILLS.filter(s => s !== 'sprechen');
function nextSkill() {
  const c = S.seen._skills || {};
  const min = Math.min(...MIX_SKILLS.map(s => c[s] || 0));
  return pickRandom(MIX_SKILLS.filter(s => (c[s] || 0) === min));
}

/* ---------- build sessions ---------- */
function buildMix() {
  const n = S.settings.mix;
  const q = [];
  balanced(vocabPool().filter(x => !heldBack(x.k)), Math.max(2, n - ((DATA.grammar.fehler || []).length ? 4 : 3) - (sdSets().length ? 1 : 0)), x => x.k).forEach(c => q.push({ t: 'vocab', c }));
  choose(decodePool(), 1, x => x.k).forEach(c => q.push({ t: 'decode', c }));
  const lidLeft = Math.max(1, Math.min(2, 5 - ((S.days[today()] || {}).lid || 0)));
  lidPick(lidLeft).forEach(c => q.push({ t: 'lid', c })); // continues where the lessons left off
  // one of Braun's own letter mistakes per mix, or in every second mix a Wortbank or da-word sentence (Sprachbausteine 2)
  S.feMix = (S.feMix || 0) + 1; save();
  const wb = [...(DATA.grammar.wortbank || []), ...(DATA.grammar.daword || [])];
  if (wb.length && S.feMix % 2) q.push({ t: 'fe', c: { ...fehlerPick(null, wb), tag: 'Wortbank' } });
  else if ((DATA.grammar.fehler || []).length) q.push({ t: 'fe', c: fehlerPick() });
  if (sdSets().length) q.push({ t: 'sd', c: sdPick() }); // one short typed sentence (Mini-Schreiben) per mix
  const sk = nextSkill(); q.push(skillItem(sk));
  return q;
}
function skillItem(kind) {
  if (kind === 'wb') return wbItem();
  if (kind === 'telc') return telcPart(pickRandom(TELC_QUICK));
  const list = DATA.tasks[kind];
  const { i, item } = leastSeen(kind, list);
  return { t: kind, c: item, i };
}
function buildSection(kind) {
  if (kind === 'wb') return [wbItem()];
  if (kind === 'vocab') return balanced(vocabPool().filter(x => !heldBack(x.k)), 10, x => x.k).map(c => ({ t: 'vocab', c }));
  if (kind === 'review') return reviewRound(10);
  if (kind === 'decode') return balanced(decodePool(), 5, x => x.k).map(c => ({ t: 'decode', c }));
  if (kind === 'lid') return choose(lidPool(), 5, x => x.k).map(c => ({ t: 'lid', c }));
  const n = kind === 'hoeren' ? 4 : kind === 'hb1' ? 1 : kind === 'lesen' || kind === 'party' ? 2 : 3;
  const out = []; const used = new Set();
  for (let j = 0; j < n; j++) { const it = skillItem(kind); if (used.has(it.i)) continue; used.add(it.i); markSeen(kind, it.i); out.push(it); }
  return out;
}

/* Wiederholen: words you studied recently (last 14 days), least recently seen first,
   so the same words keep coming back even when the schedule says "not yet". */
function reviewPool() {
  const since = Date.now() - 14 * DAY;
  return vocabPool().filter(x => { const r = srsGet(x.k); return r && (r.l || 0) > since; })
    .sort((a, b) => (S.srs[a.k].l || 0) - (S.srs[b.k].l || 0));
}
function reviewRound(n) {
  const due = vocabPool().filter(x => isDue(x.k) && !heldBack(x.k));
  const pick = [...due, ...reviewPool().filter(x => !isDue(x.k) && !heldBack(x.k))].slice(0, n);
  return shuffle(pick).map(c => ({ t: 'vocab', c }));
}

/* ---------- streak & stats ---------- */
function recordItem(correct, type) {
  const d = today();
  const day = S.days[d] ||= { n: 0, ok: 0 };
  day.n++; if (correct) day.ok++; if (type === 'lid') day.lid = (day.lid || 0) + 1;
  if (S.streak.last !== d) {
    const y = new Date(Date.now() - DAY).toLocaleDateString('sv');
    S.streak.n = S.streak.last === y ? S.streak.n + 1 : 1;
    S.streak.last = d;
    S.streak.best = Math.max(S.streak.best || 0, S.streak.n);
  }
  save();
}
function streakNow() { const y = new Date(Date.now() - DAY).toLocaleDateString('sv'); return (S.streak.last === today() || S.streak.last === y) ? S.streak.n : 0; }

/* ---------- views ---------- */
function home() {
  stopSpeech();
  session = null;
  const dueV = vocabPool().filter(x => isDue(x.k)).length;
  const newV = vocabPool().filter(x => !srsGet(x.k)).length;
  const lidAll = lidPool(); const lidDone = lidAll.filter(x => srsGet(x.k)).length;
  const t = S.days[today()] || { n: 0 };
  $app.innerHTML = `
    <div class="top">
      <div><h1>Deutsch in 2 Minuten</h1><p class="muted small">Statt scrollen: kurz lernen.</p></div>
      <button class="iconbtn" data-go="settings" aria-label="Einstellungen">⚙︎</button>
    </div>
    <div class="row" style="margin:14px 0 16px;flex:none">
      <span class="pill fire" style="flex:none">🔥 ${streakNow()} Tag${streakNow() === 1 ? '' : 'e'}</span>
      <span class="pill" style="flex:none">Woche ${S.settings.week}</span>
      <span class="pill" style="flex:none">Heute: ${t.n} · 🇩🇪 ${t.lid || 0}/5</span>
    </div>
    ${countdownRow()}
    ${missionCard()}
    <button class="btn primary" data-start="mix">▶ 2-Minuten-Mix</button>
    <p class="muted small" style="text-align:center">Ein paar Wörter, eine Einbürgerungsfrage und eine kurze Übung</p>
    <button class="btn ghost" data-go="words" style="margin-top:12px;text-align:left">🔍 Wort suchen (Deutsch / Englisch)</button>
    ${progressCard()}
    <div class="grid" style="margin-top:12px">
      ${wbTile()}
      ${tile('vocab', '10 Wörter', `${dueV} zum Wiederholen · ${newV} neu${b1Focus() ? ' · B1-Fokus' : ''}`)}
      ${tile('review', 'Wiederholen', `${reviewPool().length} Wörter der letzten 2 Wochen`)}
      <button class="tile" data-go="tests"><b>📝 Probetests</b><span>B1 & Einbürgerungstest mit Ergebnis</span></button>
      <button class="tile" data-go="exam"><b>🎯 telc B1</b><span>Lesen, Sprachbausteine, Hören, Brief, Sprechen im Prüfungsformat</span></button>
      <button class="tile" data-go="lid"><b>Leben in Deutschland</b><span>Lektionen + Fragen · ${lidDone}/${lidAll.length} beantwortet</span></button>
      <button class="tile" data-go="fehler"><b>✍️ Meine Fehler</b><span>${(DATA.grammar.fehler || []).length} Sätze aus deinen Briefen · ${fehlerWeak()} noch schwach</span></button>
      <button class="tile" data-go="gaps"><b>📄 Lückentexte</b><span>Ganze Texte, eine Wortliste für alle Lücken · ${Object.keys(S.gaps || {}).length}/${gapTexts('sb2').length + gapTexts('sb2m').length} gemacht</span></button>
      <button class="tile" data-go="wortbank"><b>🧩 Wortbank</b><span>Einzelne Sätze: damit, daran, denn, ob … für Sprachbausteine 2</span></button>
      <button class="tile" data-go="daword"><b>🔗 damit, dafür, darauf</b><span>${(DATA.grammar.daword || []).length} Sätze: welches da-Wort passt?</span></button>
      <button class="tile" data-go="schreib"><b>✏️ Mini-Schreiben</b><span>5 kurze Sätze zu einem Muster${sdWeakCount() ? ` · ${sdWeakCount()} noch schwach` : ''}</span></button>
      <button class="tile" data-go="grammar"><b>Grammatik-Training</b><span>Ein Thema, so lange du willst</span></button>
    </div>
    <details style="margin-top:12px"><summary>Mehr üben</summary>
      <div class="grid" style="margin-top:10px">
        ${tile('party', 'Party-Hören', 'Schnelle Alltagsdialoge')}
        ${tile('decode', 'Entschlüsseln', 'Wörter aus Teilen')}
        ${tile('hoeren', 'Diktat', 'Hören & tippen')}
        ${tile('schreiben', 'Schreiben', 'Ein Satz, mit Muster')}
        ${tile('sprechen', 'Sprechen', 'Für zu Hause: laut antworten')}
        <button class="tile" data-go="import"><b>＋ Quizlet-Import</b><span>${S.decks.length} eigene Stapel</span></button>
      </div></details>
    </div>`;
}
const tile = (k, title, sub) => `<button class="tile" data-start="${k}"><b>${esc(title)}</b><span>${esc(sub)}</span></button>`;

function startSession(kind) {
  if (kind.startsWith('test:')) return startTest(kind.slice(5));
  if (kind === 'gaps' || kind.startsWith('gaps:')) return startGapText(kind.slice(5));
  if (kind.startsWith('telc:')) return startQueue(kind, telcModule(kind.slice(5)), {});
  const q = kind === 'mix' ? buildMix() : buildSection(kind);
  if (kind === 'mix') q.filter(x => SKILLS.includes(x.t)).forEach(x => { if (x.i !== undefined && x.t !== 'telc') markSeen(x.t, x.i); (S.seen._skills ||= {})[x.t] = (S.seen._skills[x.t] || 0) + 1; save(); });
  if (!q.length) { toast(kind === 'review' ? 'Noch keine gelernten Wörter. Mach zuerst eine 10-Wörter-Runde!' : 'Gerade nichts fällig. Komm später wieder!'); return; }
  startQueue(kind, q, kind === 'review' ? { practice: true } : {});
}
function startQueue(kind, q, extra) {
  session = { kind, q, pos: 0, ok: 0, pts: 0, max: 0, start: Date.now(), again: {}, ...extra };
  clearInterval(window._tick);
  window._tick = setInterval(() => { const el = document.querySelector('.timer'); if (el && session) el.textContent = fmtTime(Date.now() - session.start); }, 1000);
  renderItem();
}
const fmtTime = ms => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function frame(inner, tag) {
  const { pos, q } = session;
  const mod = q[pos].c && q[pos].c.mod; if (mod && !tag.includes(mod)) tag += ' · ' + mod;
  return `
    <div class="top">
      <button class="iconbtn" data-go="home" aria-label="Schließen">✕</button>
      <span class="muted">${pos + 1} / ${q.length}</span>
      <span class="pill timer">${fmtTime(Date.now() - session.start)}</span>
    </div>
    <div class="progress"><i style="width:${(pos / q.length) * 100}%"></i></div>
    <div class="card"><div class="tag">${esc(tag)}</div>${inner}</div>`;
}

function next(correct) {
  recordItem(correct, session.q[session.pos].t);
  if (correct) session.ok++;
  session.pos++;
  if (session.pos >= session.q.length) return finish();
  renderItem();
}
function finish() {
  clearInterval(window._tick); stopSpeech();
  if (session.test && session.max) (S.tests ||= []).push({ id: session.test.id, d: today(), p: session.pts, m: session.max }), save();
  const secs = Math.round((Date.now() - session.start) / 1000);
  $app.innerHTML = `
    <div class="card done"><div class="body">
      <div class="big">${session.test ? '📝' : streakNow() > 1 ? '🔥' : '✅'}</div>
      <h1>${session.test ? 'Test beendet' : 'Gut gemacht!'}</h1>
      <p class="muted">${session.q.length} Aufgaben in ${fmtTime(secs * 1000)} · Serie: ${streakNow()} Tag${streakNow() === 1 ? '' : 'e'}</p>
      ${session.lesson ? lessonFinishHtml(session.lesson) : ''}
      ${session.test ? testResultHtml() : ''}
    </div>
    <div class="stack actions">${session.lesson ? lessonFinishActions(session.lesson) : `
      <button class="btn primary" data-start="${session.test ? 'test:' + session.test.id : session.kind}">${session.test ? 'Neuer Test' : 'Noch eine Runde'}</button>
      <button class="btn ghost" data-go="home">Fertig</button>`}
    </div></div>`;
  if (session.lesson) wireLessonFinish(session.lesson);
}

function renderItem() {
  stopSpeech();
  slipInLater();
  const it = session.q[session.pos];
  ({ vocab: (c) => vVocab(c, it.lt), decode: vDecode, lid: vLid, lesen: vLesen, hoeren: vHoeren, schreiben: vSchreiben, sprechen: vSprechen, party: vParty, wb: vWb, hb1: vHb1, tq: vTq, telc: vTelc, fe: vFe, sd: vSd })[it.t](it.c);
  window.scrollTo(0, 0);
}

/* --- Wortschatz (flashcard) --- */
function vVocab(c, fromLater) {
  const tag = (c.deck ? `Wortschatz · ${c.deck}` : 'Wortschatz') + (fromLater ? ' · ↻ noch einmal' : '');
  const front = `<div class="lvrow">${lvBadge(c.lv)}${c.lv && !isExam(c) ? '<span class="small muted">über B1</span>' : ''}</div><div class="word"${c.w.length > 40 ? ' style="font-size:22px;font-weight:500"' : ''}>${esc(c.w)}</div>${c.s ? `<div class="sentence">${esc(c.s)}</div>` : ''}`;
  $app.innerHTML = frame(`
    <div class="top" style="margin-top:6px"><button class="speak" id="say" aria-label="Vorlesen">🔊</button></div>
    <div class="body flipzone" id="flip">${front}<p class="muted small" style="margin-top:22px">Tippen zum Umdrehen</p></div>`, tag);
  const speakText = c.s ? `${c.w}. ${c.s}` : c.w;
  document.getElementById('say').onclick = () => say(speakText);
  document.getElementById('flip').onclick = () => {
    document.querySelector('.card').innerHTML = `<div class="tag">${esc(tag)}</div>
      <div class="top" style="margin-top:6px"><button class="speak" id="say" aria-label="Vorlesen">🔊</button></div>
      <div class="body">${front}
        <div class="big" style="margin-top:18px">${esc(c.m)}</div>
        ${c.x ? `<div class="morph">${esc(c.x)}</div>` : ''}
        ${extras(c)}
      </div>
      <div class="rate">
        <button class="btn again" data-g="0">Nochmal</button>
        <button class="btn good" data-g="1">Gut</button>
        <button class="btn easy" data-g="2">Leicht</button>
      </div>`;
    document.getElementById('say').onclick = () => say(speakText);
    document.querySelectorAll('[data-g]').forEach(b => b.onclick = () => {
      const g = +b.dataset.g;
      if (session.practice) practiceGrade(c.k, g); else grade(c.k, g);
      trackLater(c.k, g, fromLater);
      // Nochmal: the card also comes back at the end of this round (up to twice)
      const n = session.again[c.k] = (session.again[c.k] || 0) + (g === 0 ? 1 : 0);
      if (g === 0 && n <= 2) session.q.push({ t: 'vocab', c });
      next(g > 0);
    });
  };
}

function extras(c) {
  const lvText = c.lv ? (c.gl ? `${c.lv} · Goethe-Wortliste` : isExam(c) ? `${c.lv} (geschätzt)` : `${c.lv} · über B1, nicht in der Prüfung`) : '';
  const rows = [['Formen', c.f], ['Plural', c.pl], ['Rektion', c.rp], ['Kollokation', c.col], ['Niveau', lvText]].filter(r => r[1]);
  return rows.length ? `<div class="small" style="margin-top:10px">${rows.map(([k, v]) => `<div class="statline"><span class="muted">${k}</span><span>${esc(v)}</span></div>`).join('')}</div>` : '';
}
const checklist = c => c.chk && c.chk.length ? `<div class="morph" style="margin-top:12px"><b>Check zuerst:</b>${c.chk.map((t, i) => `<label style="display:flex;gap:8px;margin-top:6px"><input type="checkbox" style="width:auto"> ${esc(t)}</label>`).join('')}</div>` : '';

/* --- multiple-choice helper --- */
function mc({ tag, head, options, answer, onDone, after, en }) {
  const order = shuffle(options.map((o, i) => i));
  $app.innerHTML = frame(`<div class="body">${head}
    <div id="opts">${order.map(i => `<button class="opt" data-i="${i}">${esc(options[i])}</button>`).join('')}</div>
    <div id="fb"></div></div>`, tag);
  document.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    const i = +b.dataset.i, ok = i === answer;
    session.max++; if (ok) session.pts++;
    if (session.test && !ok) session.missed.push(`${stripTags(head)} → ${options[answer]}`);
    document.querySelectorAll('.opt').forEach(x => { x.disabled = true; if (+x.dataset.i === answer) x.classList.add('right'); });
    if (!ok) b.classList.add('wrong');
    if (en) document.querySelectorAll('.opt').forEach(x => { const t = en[+x.dataset.i]; if (t) x.insertAdjacentHTML('beforeend', `<span class="opt-en">${esc(t)}</span>`); });
    document.getElementById('fb').innerHTML = `<div class="feedback">${ok ? '✅ Richtig!' : '❌ Leider falsch.'} ${(typeof after === 'function' ? after(ok) : after) || ''}</div>
      <button class="btn primary actions" id="nx">Weiter</button>`;
    document.getElementById('nx').onclick = () => { onDone(ok); };
  });
}

const stripTags = h => { const d = document.createElement('div'); d.innerHTML = h; d.querySelectorAll('details,button,.lvrow,.small').forEach(e => e.remove()); const t = d.textContent.replace(/\s+/g, ' ').trim(); return t.length > 170 ? '… ' + t.slice(-160) : t; };

/* --- Test-Frage (Wortschatz/Grammatik, multiple choice) --- */
function vTq(c) {
  mc({ tag: c.tag, head: `<p class="sentence" style="font-size:20px">${c.html}</p>`, options: c.o, answer: c.a,
    after: c.why ? `<p class="small" style="margin-top:8px">${c.why}</p>` : '', onDone: ok => next(ok) });
}

/* --- Meine Fehler (one item in the mix) --- */
function vFe(c) {
  mc({ tag: `${c.tag || 'Meine Fehler'} · ${c.c}`, head: `<p class="sentence" style="font-size:19px">${c.t.replace(/___/g, '<b>_____</b>')}</p>`, options: c.o, answer: 0,
    after: `<p class="small" style="margin-top:8px">${esc(c.w)}</p>${yourSlip(c)}`, onDone: ok => { fehlerRecord(c.id, ok); next(ok); } });
}

/* --- Entschlüsseln --- */
function vDecode(c) {
  mc({
    tag: 'Entschlüsseln · Was bedeutet das?',
    head: `<div class="lvrow">${lvBadge(c.lv)}</div><div class="word">${esc(c.w)}</div><div class="sentence">${esc(c.s)}</div>`,
    options: c.o, answer: c.a,
    after: `<div class="morph" style="margin-top:10px">${esc(c.p)}</div>`,
    onDone: ok => { grade(c.k, ok ? 1 : 0); next(ok); }
  });
}

/* --- Leben in Deutschland --- */
function vLid(c) {
  const l = lessonById(c.lesson);
  mc({
    tag: `Leben in Deutschland${c.s ? ' · ' + STATES[c.s] : ''}${c.n ? ` · Lektion ${lessonNum(c.lesson)}, Frage ${c.n}/${c.of}` : ''}`,
    head: `<div class="big" style="font-size:22px">${esc(c.q)}</div><div id="qen"></div>
      ${lessonHasText(l) ? `<details style="background:var(--card2)"><summary class="small muted">📘 Lektion: ${esc(l.title)}</summary>${lessonPointsHtml(l)}</details>` : ''}`,
    options: c.o, answer: c.a, en: c.oe,
    after: ok => {
      if (c.en) document.getElementById('qen').innerHTML = `<p class="q-en">${esc(c.en)}</p>`;
      const why = c.x ? `<div class="why"><b>Warum?</b> ${esc(c.x)}</div>` : '';
      const more = lessonHasText(l) ? `<details style="background:var(--card2);margin-top:10px"><summary class="small">📘 Mehr in der Lektion: ${esc(l.title)}</summary>${visualHtml(l.visual)}${lessonPointsHtml(l)}</details>` : '';
      return why + more;
    },
    onDone: ok => { grade(c.k, ok ? 1 : 0); next(ok); }
  });
}

/* --- Lesen --- */
function vLesen(c) {
  let qi = 0, score = 0;
  const show = () => {
    const q = c.q[qi];
    mc({
      tag: `Lesen · Frage ${qi + 1}/${c.q.length}`,
      head: `<p style="font-size:17px;background:var(--card2);padding:14px;border-radius:14px">${esc(c.t)}</p>
        <p style="margin-top:14px;font-weight:600">${esc(q.q)}</p>`,
      options: q.o, answer: q.a,
      onDone: ok => { if (ok) score++; qi++; if (qi < c.q.length) show(); else next(score === c.q.length); }
    });
  };
  show();
}

/* --- Hören (dictation) --- */
function words(s) { return s.toLowerCase().replace(/[.,!?;:„“"()]/g, ' ').split(/\s+/).filter(Boolean); }
function diffWords(expected, got) {
  const a = words(expected), b = words(toUmlauts(got, expected)), A = expected.replace(/[.,!?;:„“"()]/g, ' ').split(/\s+/).filter(Boolean);
  const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0; const out = [];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push(`<span class="ok">${esc(A[i])}</span>`); i++; j++; }
    else if (j < b.length && (i >= a.length || L[i][j + 1] >= L[i + 1][j])) { j++; } // extra typed word: skip
    else { out.push(`<span class="miss">${esc(A[i])}</span>`); i++; }
  }
  return { html: out.join(' '), score: a.length ? L[0][0] / a.length : 0 };
}
function vHoeren(item) {
  const text = typeof item === 'string' ? item : item.t;
  $app.innerHTML = frame(`<div class="body">
    <p>Hör zu und schreib den Satz auf.</p>
    <div class="row" style="margin:14px 0">
      <button class="btn" id="p1">🔊 Abspielen</button>
      <button class="btn ghost" id="p2">🐢 Langsam</button>
    </div>
    <textarea id="ans" placeholder="Was hast du gehört?" autocapitalize="sentences" autocomplete="off" spellcheck="false"></textarea>
    <div id="fb"></div>
    <button class="btn primary actions" id="chk">Prüfen</button></div>`, 'Hören · Diktat');
  document.getElementById('p1').onclick = () => say(text, 0.95);
  document.getElementById('p2').onclick = () => say(text, 0.7);
  setTimeout(() => say(text, 0.95), 300);
  document.getElementById('chk').onclick = function () {
    const d = diffWords(text, document.getElementById('ans').value);
    const ok = d.score >= 0.9;
    document.getElementById('fb').innerHTML = `<div class="feedback"><p class="diff">${d.html}</p>
      <p class="muted small">${Math.round(d.score * 100)}% der Wörter richtig. <span style="color:#ffb59a">Markiert</span> = fehlt oder falsch geschrieben.</p>
      <p class="small">Lösung: ${esc(text)}</p></div>`;
    this.textContent = 'Weiter'; this.onclick = () => next(ok);
  };
}

/* --- Schreiben --- */
function vSchreiben(c) {
  $app.innerHTML = frame(`<div class="body">
    <p class="big" style="font-size:19px;white-space:pre-line">${esc(c.p)}</p>
    <textarea id="ans" style="margin-top:14px" placeholder="Auf Deutsch schreiben …" autocapitalize="sentences" spellcheck="false"></textarea>
    ${checklist(c)}
    <div id="fb"></div>
    <button class="btn primary actions" id="chk">Musterlösung zeigen</button></div>`, 'Schreiben');
  document.getElementById('chk').onclick = function () {
    document.getElementById('fb').innerHTML = `<div class="morph" style="white-space:pre-line"><b>Muster:</b> ${esc(c.m)}</div>
      <p class="feedback">💡 ${esc(c.tip)}</p>
      <p class="muted small">Vergleiche: Stimmen Verbposition, Fall und Endungen?</p>
      ${askBtn}
      <div class="rate" style="grid-template-columns:1fr 1fr">
        <button class="btn again" data-ok="0">Noch unsicher</button>
        <button class="btn easy" data-ok="1">Hab ich gut gemacht</button></div>`;
    document.getElementById('askc').onclick = () => askAI(c.p, document.getElementById('ans').value, c.m, c.mod === 'telc Brief' ? 'telc' : undefined);
    this.remove();
    document.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => next(b.dataset.ok === '1'));
  };
}

/* Feedback on free writing: copy a ready prompt and open Gemini, where Braun pastes it. */
function askAI(task, text, model, kind) {
  if (!text || !text.trim()) return toast(kind === 'speak' ? 'Nimm zuerst etwas auf' : 'Schreib zuerst etwas');
  const typing = 'Hinweis: Wenn ich ae, oe, ue oder ss statt ä, ö, ü oder ß tippe, werte das bitte nicht als Fehler.';
  const prompt = kind === 'telc' ? `Bitte bewerte meinen Brief wie ein Prüfer bei telc Deutsch B1 (Schriftlicher Ausdruck, max. 45 Punkte): Aufgabenbewältigung (A=15, B=9, C=3), Kommunikative Gestaltung, Wortschatz und Strukturelle Richtigkeit (je A=10, B=6, C=2). Prüfe, ob alle vier Leitpunkte behandelt sind und Anrede und Gruß passen. ${typing} Dann: die wichtigsten Fehler mit Erklärung auf Englisch und eine verbesserte Version.\n\nAufgabe: ${task}\n\nMein Brief: ${text.trim()}` : `Ich lerne Deutsch (Niveau B1, Ziel C1). Bitte korrigiere meinen ${kind === 'speak' ? 'gesprochenen Text (automatisch transkribiert, Satzzeichen ignorieren)' : 'Text'} wie ein freundlicher Lehrer.\n\nAufgabe: ${task}\n\nMein Text: ${text.trim()}\n\n${kind === 'speak' ? '' : typing + '\n\n'}Bitte: 1) korrigierte Version, 2) jeden Fehler kurz auf Englisch erklären (warum), 3) eine natürlichere Formulierung, wie Muttersprachler es sagen würden, 4) eine Note von 1 bis 5 für Grammatik und Natürlichkeit. ${model ? `Zum Vergleich, eine Musterlösung: ${model}` : ''}`;
  if (navigator.clipboard) navigator.clipboard.writeText(prompt).then(() => toast('Prompt kopiert. In Gemini einfügen.'), () => toast('Kopieren ging nicht'));
  window.open('https://gemini.google.com/app', '_blank');
}
const askBtn = '<button class="btn ghost" id="askc" style="margin-top:10px">✨ Mit Gemini prüfen</button>';

/* --- Sprechen --- */
function vSprechen(c) {
  $app.innerHTML = frame(`<div class="body">
    <p class="big" style="font-size:20px;white-space:pre-line">${esc(c.p)}</p>
    <button class="speak" id="say">🔊 Frage anhören</button>
    ${Recog ? `<button class="mic" id="mic" aria-label="Aufnehmen">🎤</button><p class="muted small" style="text-align:center" id="hint">Tippen und laut antworten</p>`
      : `<p class="muted small" style="margin-top:16px">Sag deine Antwort laut (ca. 20 Sekunden), dann vergleiche mit dem Muster.</p>`}
    <div id="said"></div>
    ${checklist(c)}
    <div id="fb"></div>
    <button class="btn primary actions" id="chk">Muster zeigen</button></div>`, 'Sprechen');
  document.getElementById('say').onclick = () => say(c.p);
  if (Recog) {
    let rec = null, on = false, final = '';
    const mic = document.getElementById('mic');
    mic.onclick = () => {
      if (on) { rec.stop(); return; }
      rec = new Recog(); rec.lang = 'de-DE'; rec.interimResults = true; rec.continuous = true;
      final = '';
      rec.onresult = e => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) final += r[0].transcript + ' '; else interim += r[0].transcript; }
        document.getElementById('said').innerHTML = `<div class="morph"><b>Du hast gesagt:</b> ${esc(final + interim)}</div>`;
      };
      rec.onend = () => { on = false; mic.classList.remove('on'); document.getElementById('hint').textContent = 'Tippen zum erneuten Aufnehmen'; };
      rec.onerror = e => { toast(e.error === 'not-allowed' ? 'Mikrofon nicht erlaubt' : 'Spracherkennung: ' + e.error); };
      rec.start(); on = true; mic.classList.add('on'); document.getElementById('hint').textContent = 'Ich höre zu … tippen zum Stoppen';
    };
  }
  document.getElementById('chk').onclick = function () {
    document.getElementById('fb').innerHTML = `<div class="morph"><b>Muster:</b> ${esc(c.m)} <button class="speak" id="saym">🔊</button></div>
      <p class="feedback">💡 ${esc(c.tip)}</p>
      ${askBtn}
      <div class="rate" style="grid-template-columns:1fr 1fr">
        <button class="btn again" data-ok="0">Noch unsicher</button>
        <button class="btn easy" data-ok="1">Lief gut</button></div>`;
    document.getElementById('saym').onclick = () => say(c.m);
    document.getElementById('askc').onclick = () => askAI(c.p, (document.getElementById('said').textContent || '').replace(/^Du hast gesagt:\s*/, ''), c.m, 'speak');
    this.remove();
    document.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => next(b.dataset.ok === '1'));
  };
}
/* --- Party-Hören: fast casual dialogue, transcript hidden until tapped --- */
function vParty(c) {
  const lines = c.lines;
  $app.innerHTML = frame(`<div class="body">
    <p>Hör dir das Gespräch an. Es ist schnell und umgangssprachlich, wie auf einer Feier.</p>
    <div class="row" style="margin:14px 0"><button class="btn" id="p1">🔊 Abspielen</button><button class="btn ghost" id="p2">🐢 Langsam</button></div>
    <details id="tr" style="background:var(--card2)"><summary class="small">Transkript zeigen</summary>
      ${lines.map(l => `<p class="small"><b>${esc(l.sp)}:</b> ${esc(l.t)}</p>`).join('')}</details>
    <p style="margin-top:14px;font-weight:600">${esc(c.q)}</p>
    <div id="opts">${shuffle(c.o.map((o, i) => i)).map(i => `<button class="opt" data-i="${i}">${esc(c.o[i])}</button>`).join('')}</div>
    <div id="fb"></div></div>`, 'Party-Hören');
  const play = rate => playLines(lines, rate);
  document.getElementById('p1').onclick = () => play(1.0);
  document.getElementById('p2').onclick = () => play(0.8);
  setTimeout(() => play(1.0), 300);
  document.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    const i = +b.dataset.i, ok = i === c.a;
    document.querySelectorAll('.opt').forEach(x => { x.disabled = true; if (+x.dataset.i === c.a) x.classList.add('right'); });
    if (!ok) b.classList.add('wrong');
    document.getElementById('tr').open = true;
    document.getElementById('fb').innerHTML = `<div class="feedback">${ok ? '✅ Richtig!' : '❌ Leider falsch.'} Lies das Transkript und hör noch einmal.</div><button class="btn primary actions" id="nx">Weiter</button>`;
    document.getElementById('nx').onclick = () => next(ok);
  });
}
function playLines(lines, rate) {
  if (!('speechSynthesis' in window)) return toast('Sprachausgabe nicht verfügbar');
  speechSynthesis.cancel();
  pickVoice();
  const speakers = [...new Set(lines.map(l => l.sp))];
  // the two best-sounding voices with different names, so speakers differ
  const cast = [];
  deVoices.forEach(v => { const base = v.name.split(/[\s(]/)[0]; if (cast.length < 2 && !cast.some(c => c.name.split(/[\s(]/)[0] === base)) cast.push(v); });
  lines.forEach(l => {
    const u = new SpeechSynthesisUtterance(l.t); u.lang = 'de-DE'; u.rate = rate;
    const idx = speakers.indexOf(l.sp);
    if (cast.length > 1) u.voice = cast[idx % cast.length]; else { if (deVoice) u.voice = deVoice; u.pitch = idx % 2 ? 0.92 : 1.06; }
    speechSynthesis.speak(u);
  });
}

/* --- Arbeitsheft (digital workbook): one step per session --- */
const WB_STEPS = ['read', 'comp', 'cloze', 'gram', 'write'];
const WB_NAMES = { read: 'Lesen', comp: 'Textverständnis', cloze: 'Lückentext', gram: 'Grammatik', write: 'Schreiben' };
function wbPos() { const w = S.wb || { u: 0, s: 0 }; const n = (DATA.workbook || []).length; return n ? { u: Math.min(w.u, n - 1), s: w.u >= n ? 0 : w.s, finished: w.u >= n } : null; }
function wbItem() { const p = wbPos(); return p ? { t: 'wb', c: { u: p.u, s: p.s } } : skillItem('lesen'); }
function wbTile() {
  const p = wbPos(); if (!p) return '';
  const u = DATA.workbook[p.u];
  return `<button class="tile" data-start="wb" style="grid-column:1/-1;min-height:0"><b>📖 Arbeitsheft</b>
    <span>${p.finished ? 'Alle Einheiten fertig. Wiederholen?' : `Einheit ${p.u + 1}: ${esc(u.title)} · Schritt ${p.s + 1}/5 (${WB_NAMES[WB_STEPS[p.s]]})`}</span>
    <span>${esc(u.grammar)} ${lvBadge(u.lv)}</span></button>`;
}
function wbAdvance(c) {
  const w = S.wb || { u: 0, s: 0 };
  if (w.u === c.u && w.s === c.s) { w.s++; if (w.s >= WB_STEPS.length) { w.s = 0; w.u++; } }
  if (w.u >= DATA.workbook.length) { w.u = 0; w.s = 0; }
  S.wb = w; save();
}
function glossed(u) {
  let html = esc(u.passage);
  u.gloss.forEach((g, i) => { const w = esc(g.w); const at = html.indexOf(w); if (at >= 0) html = html.slice(0, at) + `<button class="gl" data-g="${i}">${w}</button>` + html.slice(at + w.length); });
  return html.split(/\n\n+/).map(p => `<p>${p}</p>`).join('');
}
function wbGlossHandlers(u) {
  document.querySelectorAll('.gl').forEach(b => b.onclick = () => toast(`${u.gloss[+b.dataset.g].w}: ${u.gloss[+b.dataset.g].m}`));
}
function vWb(c) {
  const u = DATA.workbook[c.u], step = WB_STEPS[c.s];
  const tag = `Arbeitsheft · Einheit ${c.u + 1} · ${c.s + 1}/5 ${WB_NAMES[step]}`;
  const done = ok => { wbAdvance(c); next(ok); };
  const passage = `<div class="passage">${glossed(u)}</div>`;
  const words = `<details style="background:var(--card2)"><summary class="small">Wörter (${u.gloss.length})</summary>${u.gloss.map(g => `<p class="small"><b>${esc(g.w)}</b> = ${esc(g.m)}</p>`).join('')}</details>`;
  if (step === 'read') {
    $app.innerHTML = frame(`<div class="body"><h2 style="margin-top:4px">${esc(u.title)}</h2>
      <p class="small muted">Lies den Text. Tippe auf <span class="gl" style="pointer-events:none">markierte Wörter</span> für die Bedeutung.</p>
      ${passage}${words}
      <button class="btn primary actions" id="ok">Gelesen ✓</button></div>`, tag);
    wbGlossHandlers(u);
    document.getElementById('ok').onclick = () => done(true);
  } else if (step === 'comp') {
    let qi = 0, score = 0;
    const show = () => {
      const q = u.comp[qi];
      mc({ tag: `${tag} ${qi + 1}/${u.comp.length}`,
        head: `<details style="background:var(--card2)"><summary class="small">Text nochmal lesen</summary>${passage}</details><p style="margin-top:14px;font-weight:600">${esc(q.q)}</p>`,
        options: q.o, answer: q.a,
        onDone: ok => { if (ok) score++; qi++; if (qi < u.comp.length) show(); else done(score === u.comp.length); } });
      wbGlossHandlers(u);
    };
    show();
  } else if (step === 'cloze') {
    const z = u.cloze;
    const text = esc(z.t).replace(/\{(\d+)\}/g, (_, n) => `<input class="gap" data-n="${n - 1}" autocomplete="off" autocapitalize="off" spellcheck="false">`);
    $app.innerHTML = frame(`<div class="body"><p class="small muted">Ergänze die Lücken${z.bank ? ' mit den Wörtern unten (antippen)' : ''}.</p>
      <p style="line-height:2.3">${text}</p>
      ${z.bank ? `<div id="bank">${shuffle(z.ans.map((a, i) => i)).map(i => `<button class="chip" data-i="${i}">${esc(z.ans[i])}</button>`).join('')}</div>` : ''}
      <div id="fb"></div><button class="btn primary actions" id="chk">Prüfen</button></div>`, tag);
    let focus = null;
    document.querySelectorAll('.gap').forEach(g => g.onfocus = () => focus = g);
    document.querySelectorAll('.chip').forEach(ch => ch.onclick = () => {
      const target = (focus && !focus.value) ? focus : [...document.querySelectorAll('.gap')].find(g => !g.value);
      if (!target) return; target.value = ch.textContent; ch.disabled = true; focus = null;
    });
    document.getElementById('chk').onclick = function () {
      let right = 0;
      document.querySelectorAll('.gap').forEach(g => {
        const want = z.ans[+g.dataset.n], ok = sameAnswer(g.value, want);
        if (ok) right++; g.classList.add(ok ? 'right' : 'wrong'); g.disabled = true;
        if (!ok) g.insertAdjacentHTML('afterend', ` <span class="small" style="color:var(--good)">${esc(want)}</span>`);
      });
      document.getElementById('fb').innerHTML = `<p class="feedback">${right}/${z.ans.length} richtig.</p>`;
      this.textContent = 'Weiter'; this.onclick = () => done(right === z.ans.length);
    };
  } else if (step === 'gram') {
    const g = u.gram;
    $app.innerHTML = frame(`<div class="body"><p style="font-weight:600">${esc(u.grammar)}</p>
      <details open style="background:var(--card2)"><summary class="small">Regel</summary><p class="small">${esc(g.rule)}</p></details>
      <ol style="padding-left:20px;line-height:2.2">${g.items.map((it, i) => `<li>${esc(it.t).replace('___', `<input class="gap" data-i="${i}" autocomplete="off" autocapitalize="off" spellcheck="false">`)}</li>`).join('')}</ol>
      <div id="fb"></div><button class="btn primary actions" id="chk">Prüfen</button></div>`, tag);
    document.getElementById('chk').onclick = function () {
      let right = 0;
      document.querySelectorAll('.gap').forEach(el => {
        const it = g.items[+el.dataset.i], ok = [it.a, ...[].concat(it.alt || [])].some(a => sameAnswer(el.value, a));
        if (ok) right++; el.classList.add(ok ? 'right' : 'wrong'); el.disabled = true;
        if (!ok) el.insertAdjacentHTML('afterend', ` <span class="small" style="color:var(--good)">${esc(it.a)}</span>`);
      });
      document.getElementById('fb').innerHTML = `<p class="feedback">${right}/${g.items.length} richtig.</p>`;
      this.textContent = 'Weiter'; this.onclick = () => done(right === g.items.length);
    };
  } else {
    const w = u.write;
    $app.innerHTML = frame(`<div class="body"><p class="big" style="font-size:19px">${esc(w.p)}</p>
      <textarea id="ans" style="margin-top:12px" placeholder="Auf Deutsch schreiben …" autocapitalize="sentences" spellcheck="false"></textarea>
      ${checklist(w)}<div id="fb"></div>
      <button class="btn primary actions" id="chk">Musterlösung zeigen</button></div>`, tag);
    document.getElementById('chk').onclick = function () {
      document.getElementById('fb').innerHTML = `<div class="morph"><b>Muster:</b> ${esc(w.m)}</div>
        ${askBtn}
        <div class="rate" style="grid-template-columns:1fr 1fr"><button class="btn again" data-ok="0">Noch unsicher</button><button class="btn easy" data-ok="1">Hab ich gut gemacht</button></div>`;
      document.getElementById('askc').onclick = () => askAI(w.p, document.getElementById('ans').value, w.m);
      this.remove();
      document.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => done(b.dataset.ok === '1'));
    };
  }
}
/* Typing without German keys: ae, oe, ue and ss count as ä, ö, ü and ß. Only words that match a word of the
   expected answer are converted, so "schon" for "schön", "daß" for "dass" or a wrong ending still count as mistakes. */
const plainDe = s => s.replace(/[äöüÄÖÜß]/g, c => ({ ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' })[c]);
const DE_WORD = /[A-Za-zÄÖÜäöüß]+/g;
function toUmlauts(got, want) {
  const targets = new Map((String(want || '').match(DE_WORD) || []).filter(w => /[äöüß]/i.test(w)).map(w => [plainDe(w).toLowerCase(), w]));
  return String(got || '').replace(DE_WORD, g => {
    const p = plainDe(g).replace(/^([AOU])E(?=[a-z])/, '$1e'), w = targets.get(p.toLowerCase());
    if (!w || p.slice(1) !== plainDe(w).slice(1)) return g;
    return (p[0] === p[0].toLowerCase() ? w[0].toLowerCase() : w[0].toUpperCase()) + w.slice(1); // keep the typed capital or small letter
  });
}
const sameAnswer = (got, want) => norm(toUmlauts(got, want)) === norm(want);
const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?,]$/, '');

/* Words Braun already studied in Quizlet start as known reviews, spread over two weeks. */
function seedLearned() {
  let n = 0;
  DATA.vocab.forEach(c => { if (c.deck === 'Gelernt' && !S.srs['v:' + c.w]) { S.srs['v:' + c.w] = { b: 2, d: Date.now() + Math.random() * 14 * DAY }; n++; } });
  if (n) save();
}

/* --- Fortschritt --- */
function progressData() {
  const words = vocabPool();
  const sure = words.filter(x => (srsGet(x.k) || {}).b >= 3).length;
  const learning = words.filter(x => { const r = srsGet(x.k); return r && r.b < 3; }).length;
  const lid = lidPool(); const lidSure = lid.filter(x => (srsGet(x.k) || {}).b >= 2).length;
  const wb = S.wb || { u: 0, s: 0 }; const wbTotal = (DATA.workbook || []).length * WB_STEPS.length;
  const b1 = words.filter(isExam), b1Sure = b1.filter(x => (srsGet(x.k) || {}).b >= 3).length;
  return { words: words.length, sure, learning, b1: b1.length, b1Sure, lid: lid.length, lidSure, wbDone: Math.min(wbTotal, wb.u * WB_STEPS.length + wb.s), wbTotal };
}
const bar = (parts, total) => `<div class="pbar">${parts.map(([v, c]) => `<i style="width:${total ? (v / total) * 100 : 0}%;background:${c}"></i>`).join('')}</div>`;
function progressCard() {
  const p = progressData();
  return `<button class="tile" data-go="progress" style="width:100%;min-height:0;margin-top:14px">
    <b>📈 Dein Fortschritt</b>
    <span style="margin-top:8px">B1-Wörter sicher: ${p.b1Sure} von ${p.b1}</span>${bar([[p.b1Sure, 'var(--good)']], p.b1)}
    <span>Arbeitsheft: ${p.wbDone} von ${p.wbTotal} Schritten</span>${bar([[p.wbDone, 'var(--warn)']], p.wbTotal)}
    <span>Einbürgerungstest: ${p.lidSure} von ${p.lid} Fragen sicher</span>${bar([[p.lidSure, '#5cc8ff']], p.lid)}
  </button>`;
}
function progressView() {
  const p = progressData();
  const days = Object.keys(S.days).sort();
  const total = Object.values(S.days).reduce((a, d) => a + d.n, 0);
  const decks = {}, levels = {};
  vocabPool().forEach(x => { const o = levels[x.lv || ''] ||= { n: 0, sure: 0, seen: 0 }; o.n++; const r = srsGet(x.k); if (r) o.seen++; if (r && r.b >= 3) o.sure++; });
  vocabPool().forEach(x => { const d = x.deck || 'Basis'; const o = decks[d] ||= { n: 0, sure: 0, seen: 0 }; o.n++; const r = srsGet(x.k); if (r) o.seen++; if (r && r.b >= 3) o.sure++; });
  const last7 = Array.from({ length: 7 }, (_, i) => new Date(Date.now() - (6 - i) * DAY).toLocaleDateString('sv'));
  const max = Math.max(1, ...last7.map(d => (S.days[d] || {}).n || 0));
  $app.innerHTML = `
    <div class="top"><button class="iconbtn" data-go="home" aria-label="Zurück">←</button><h1 style="flex:1">Fortschritt</h1></div>
    <div class="row" style="margin:14px 0;flex:none">
      <span class="pill fire" style="flex:none">🔥 ${streakNow()} Tag${streakNow() === 1 ? "" : "e"}</span>
      <span class="pill" style="flex:none">Rekord: ${S.streak.best || streakNow()}</span>
      <span class="pill" style="flex:none">Seit ${days[0] ? new Date(days[0]).toLocaleDateString('de-DE') : 'heute'}</span>
    </div>
    <h2>Diese Woche</h2>
    <div class="week">${last7.map(d => { const n = (S.days[d] || {}).n || 0; return `<div><i style="height:${(n / max) * 70 + 2}px"></i><span>${new Date(d).toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2)}</span></div>`; }).join('')}</div>
    <p class="small muted">${days.length} Lerntage · ${total} Aufgaben insgesamt</p>
    <h2>Wörter</h2>
    <p class="small"><span style="color:var(--good)">■</span> sicher (eine Woche+ gemerkt) · <span style="color:var(--accent)">■</span> im Lernen · grau: noch neu</p>
    ${bar([[p.sure, 'var(--good)'], [p.learning, 'var(--accent)']], p.words)}
    <h2>Nach Niveau</h2>
    <p class="small muted">A1–B1 kommt in der Prüfung vor. B2 und C1 sind für später (Ziel C1).</p>
    ${Object.entries(levels).sort().map(([l, o]) => `<div class="statline"><span>${lvBadge(l) || 'ohne Niveau'}</span><span>${o.sure} sicher · ${o.seen - o.sure} im Lernen · ${o.n - o.seen} neu</span></div>`).join('')}
    <h2>Nach Stapel</h2>
    ${Object.entries(decks).sort((a, b) => b[1].n - a[1].n).map(([d, o]) => `<div class="statline"><span>${esc(d)}</span><span>${o.sure} sicher · ${o.seen - o.sure} im Lernen · ${o.n - o.seen} neu</span></div>`).join('')}
    <h2>Arbeitsheft</h2>
    ${bar([[p.wbDone, 'var(--warn)']], p.wbTotal)}
    <p class="small muted">Einheit ${Math.min((S.wb || { u: 0 }).u + 1, (DATA.workbook || []).length)} von ${(DATA.workbook || []).length}</p>
    <h2>Einbürgerungstest</h2>
    ${bar([[p.lidSure, '#5cc8ff']], p.lid)}
    <p class="small muted">${p.lidSure} von ${p.lid} Fragen zweimal richtig. Im Test: 33 Fragen, 17 richtig zum Bestehen.</p>
    <p class="small muted" style="margin-top:18px">Wie Wiederholung funktioniert: Jede Karte, die du kannst, kommt nach 1, 3, 7, 14, 30, 60 Tagen wieder. Jede 10er-Runde mischt fällige Wiederholungen mit neuen Wörtern. Wenn nichts fällig ist, kommen Wörter, die du am längsten nicht gesehen hast.</p>`;
}

/* --- Probetests: exam-like tests with a score at the end --- */
const TESTS = [
  { id: 'tw', t: 'telc B1 schriftlich (ohne Brief)', sub: 'Leseverstehen 1–3, Sprachbausteine 1–2, Hörverstehen 1–3: 60 Aufgaben, 180 Punkte, ca. 2 Std. Ziel: 60 %', pass: m => Math.ceil(m * 0.6) },
  { id: 'tl', t: 'telc Lesen + Sprachbausteine', sub: '5 Teile, 40 Aufgaben, 105 Punkte, 90 Min. Ziel: 60 %', pass: m => Math.ceil(m * 0.6) },
  { id: 'th', t: 'telc Hörverstehen', sub: '3 Teile, 20 Aufgaben, 75 Punkte, ca. 30 Min. Ziel: 60 %', pass: m => Math.ceil(m * 0.6) },
  { id: 'tb', t: 'telc Brief', sub: 'Ein Brief, 4 Leitpunkte, 30 Min., 45 Punkte. Mit Muster und Gemini-Bewertung' },
  { id: 'ts', t: 'telc Sprechen', sub: 'Teil 1–3 laut üben, mit Muster' },
  { id: 'lid', t: 'Einbürgerungstest', sub: '33 Fragen wie im echten Test (30 allgemein + 3 Bundesland), 60 Min., bestanden ab 17 richtig', pass: m => Math.ceil(m * 17 / 33) },
  { id: 'wg', t: 'Wortschatz & Grammatik B1', sub: '20 Fragen: 10 Wörter, 10 Grammatik', pass: m => Math.ceil(m * 0.6) }
];
/* least-seen task of one exam part, so tests rotate through all texts */
function byMod(kind, mod) {
  const seen = S.seen[kind] || {};
  const tagged = DATA.tasks[kind].map((c, i) => ({ c, i })).filter(x => x.c.mod === mod);
  if (!tagged.length) return null;
  const min = Math.min(...tagged.map(x => seen[x.i] || 0));
  const x = pickRandom(tagged.filter(x => (seen[x.i] || 0) === min));
  markSeen(kind, x.i);
  return x;
}
function startTest(id) {
  const T = TESTS.find(t => t.id === id); let q = [];
  if (id === 'lid') {
    const all = DATA.lid.map(x => ({ ...x, k: 'l:' + x.id }));
    q = [...shuffle(all.filter(x => !x.s)).slice(0, 30), ...shuffle(all.filter(x => x.s === S.settings.state)).slice(0, 3)].map(c => ({ t: 'lid', c }));
  } else if (id === 'tw') q = [...telcModule('lesen'), ...telcModule('sb'), ...telcModule('hoeren')];
  else if (id === 'tl') q = [...telcModule('lesen'), ...telcModule('sb')];
  else if (id === 'th') q = telcModule('hoeren');
  else if (id === 'tb') { const x = byMod('schreiben', 'telc Brief'); if (x) q = [{ t: 'schreiben', c: x.c, i: x.i }]; }
  else if (id === 'ts') q = ['telc Sprechen 1', 'telc Sprechen 2', 'telc Sprechen 3'].map(m => byMod('sprechen', m)).filter(Boolean).map(x => ({ t: 'sprechen', c: x.c, i: x.i }));
  else if (id === 'lesen' || id === 'schreiben' || id === 'sprechen') {
    const n = { lesen: 5, schreiben: 3, sprechen: 3 }[id], name = { lesen: 'Lesen', schreiben: 'Schreiben', sprechen: 'Sprechen' }[id];
    for (let p = 1; p <= n; p++) { const x = byMod(id, `${name} ${p}`); if (x) q.push({ t: id, c: x.c, i: x.i }); }
  } else if (id === 'hoeren') {
    const a = byMod('hb1', 'Hören 1'), b2 = byMod('hb1', 'Hören 1');
    q = [a, b2 && b2.i !== a.i ? b2 : null, ...[2, 3, 4].map(p => byMod('hb1', `Hören ${p}`))].filter(Boolean).map(x => ({ t: 'hb1', c: x.c, i: x.i }));
  } else if (id === 'wg') q = wgTest();
  if (!q.length) return toast('Dafür gibt es noch keine Aufgaben');
  startQueue('test', q, { test: T, missed: [] });
}
function wgTest() {
  const words = shuffle(vocabPool().filter(x => x.lv && isExam(x) && x.s && x.m && !x.deck?.match(/Sätze|Affixe|Redemittel/)));
  const out = words.slice(0, 10).map(c => {
    const wrong = shuffle(words.filter(x => x.m !== c.m && x.k !== c.k)).slice(0, 3).map(x => x.m);
    return { t: 'tq', c: { tag: 'Probetest · Wortschatz', html: `<b>${esc(c.w)}</b><br><span class="small muted">${esc(c.s)}</span>`, o: [c.m, ...wrong], a: 0 } };
  });
  const B = DATA.grammar.bank, topics = shuffle(Object.keys(B)).slice(0, 10);
  topics.forEach(k => {
    const it = pickRandom(B[k].filter(x => (x.t.match(/___/g) || []).length === 1));
    if (!it) return;
    const others = [...new Set(B[k].map(x => x.a).filter(a => a !== it.a && !a.includes(' ')))];
    const o = [it.a, ...shuffle(others).slice(0, 3)];
    const tp = TOPICS.find(t => t.id === k);
    out.push({ t: 'tq', c: { tag: `Probetest · Grammatik · ${tp ? tp.title : ''}`, html: esc(it.t).replace('___', '<b>_____</b>'), o, a: 0, why: esc(it.w) } });
  });
  return shuffle(out);
}
function testResultHtml() {
  const { pts, max, test } = session;
  if (!max) return `<p class="small muted">Vergleiche deine Antworten mit dem Muster. Für echtes Feedback: „Mit Gemini prüfen“.</p>`;
  const need = test.pass(max), ok = pts >= need;
  return `<div class="tile" style="min-height:0;margin-top:14px;text-align:center">
    <b style="font-size:30px">${pts} / ${max}</b><span>${Math.round(pts / max * 100)} % · zum Bestehen: ${need}</span>
    <b style="margin-top:8px;color:${ok ? 'var(--good)' : 'var(--bad)'}">${ok ? 'Bestanden ✓' : 'Noch nicht bestanden'}</b></div>
    ${session.missed.length ? `<details style="text-align:left"><summary class="small">Falsche Antworten (${session.missed.length})</summary>${session.missed.map(m => `<p class="small">${esc(m)}</p>`).join('')}</details>` : ''}`;
}
function testsView() {
  stopSpeech();
  const hist = (S.tests || []).slice().reverse();
  const last = id => { const h = hist.find(x => x.id === id); return h ? ` · zuletzt ${h.p}/${h.m} (${Math.round(h.p / h.m * 100)} %)` : ''; };
  $app.innerHTML = `
    <div class="top"><button class="iconbtn" data-go="home" aria-label="Zurück">←</button><h1 style="flex:1">Probetests</h1></div>
    <p class="small muted" style="margin:10px 0">Deine Prüfung: telc Deutsch B1. Schriftlich brauchst du 60 % von 225 Punkten (Lesen, Sprachbausteine, Hören und Brief zusammen), mündlich 60 % von 75. Jeder Test wird neu gemischt. Am Ende siehst du Punkte, ob du bestanden hättest und welche Fragen falsch waren.</p>
    <div class="stack">${TESTS.map(t => `<button class="tile" data-start="test:${t.id}" style="width:100%;min-height:0"><b>${t.t}</b><span>${t.sub}${last(t.id)}</span></button>`).join('')}</div>
    ${hist.length ? `<h2>Deine Ergebnisse</h2>${hist.slice(0, 12).map(h => { const T = TESTS.find(t => t.id === h.id); const ok = T && T.pass && h.p >= T.pass(h.m); return `<div class="statline"><span>${new Date(h.d).toLocaleDateString('de-DE')} · ${T ? T.t : h.id}</span><span style="color:${ok ? 'var(--good)' : 'var(--bad)'}">${h.p}/${h.m}</span></div>`; }).join('')}` : ''}`;
}

/* --- Countdown to the exams (dates set in Einstellungen) --- */
function countdownRow() {
  const b = daysUntil(S.settings.b1Date), l = daysUntil(S.settings.lidDate);
  const pill = (label, d) => d === null ? '' : `<span class="pill" style="flex:none">${label}: ${d > 0 ? `noch ${d} Tag${d === 1 ? '' : 'e'}` : d === 0 ? 'heute!' : 'vorbei'}</span>`;
  if (b === null && l === null) return `<button class="pill" data-go="settings" style="display:block;margin:-6px 0 14px;background:none">📅 Prüfungstermine eintragen</button>`;
  return `<div class="row" style="margin:-6px 0 14px;flex:none" data-go="settings">${pill('🎯 B1', b)}${pill('🇩🇪 LiD', l)}</div>`;
}

/* --- B1-Prüfung: telc Deutsch B1, the exam Braun is booked for --- */
const EXAM = [
  { k: 'telc:lesen', t: 'Leseverstehen', time: '90 Min. (mit Sprachbausteinen) · 75 Punkte', parts: ['Teil 1: 5 kurze Texte, 10 Überschriften zuordnen', 'Teil 2: ein längerer Zeitungstext, 5 × a/b/c', 'Teil 3: 10 Situationen, 12 Anzeigen zuordnen (x = keine passt)'] },
  { k: 'telc:sb', t: 'Sprachbausteine', time: '30 Punkte', parts: ['Teil 1: Brief mit 10 Lücken, je a/b/c', 'Teil 2: Text mit 10 Lücken, 15 Wörter zur Auswahl'], more: '<button class="btn ghost" data-go="wortbank" style="margin-top:8px;padding:12px">🧩 Wortbank: einzelne Sätze</button><button class="btn ghost" data-go="gaps" style="margin-top:8px;padding:12px">📄 Lückentexte (Teil 2)</button>' },
  { k: 'telc:hoeren', t: 'Hörverstehen', time: 'ca. 30 Min. · 75 Punkte', parts: ['Teil 1: 5 kurze Aussagen, richtig/falsch, nur einmal hören', 'Teil 2: ein Interview, 10 × richtig/falsch, zweimal', 'Teil 3: 5 Ansagen und Nachrichten, richtig/falsch, zweimal'] },
  { k: 'test:tb', t: 'Schriftlicher Ausdruck', time: '30 Min. · 45 Punkte', parts: ['Ein Brief oder eine E-Mail mit 4 Leitpunkten, mindestens ca. 100 Wörter', 'Punkte: Leitpunkte 15, Aufbau 10, Wortschatz 10, Grammatik 10'] },
  { k: 'test:ts', t: 'Mündliche Prüfung', time: 'ca. 15 Min. zu zweit + 20 Min. Vorbereitung · 75 Punkte', parts: ['Teil 1: Kontaktaufnahme (sich kennenlernen)', 'Teil 2: Gespräch über ein Thema (kurzer Text, Meinung, Erfahrung)', 'Teil 3: gemeinsam etwas planen'] }
];
function examView() {
  stopSpeech();
  const d = daysUntil(S.settings.b1Date);
  const words = vocabPool().filter(isExam); const sure = words.filter(x => (srsGet(x.k) || {}).b >= 3).length;
  $app.innerHTML = `
    <div class="top"><button class="iconbtn" data-go="home" aria-label="Zurück">←</button><h1 style="flex:1">telc Deutsch B1</h1></div>
    <p class="small muted" style="margin:10px 0">Schriftlich (Lesen, Sprachbausteine, Hören, Brief) zählt zusammen: bestanden ab <b>135 von 225</b> Punkten (60 %). Mündlich extra: ab <b>45 von 75</b>. ${d !== null && d >= 0 ? `Deine Prüfung: in <b>${d} Tagen</b>.` : '<button class="pill" data-go="settings" style="background:none">📅 Datum eintragen</button>'}</p>
    <div class="stack">${EXAM.map(m => `<div class="tile" style="min-height:0">
      <b>${m.t} <span class="muted small">· ${m.time}</span></b>
      ${m.parts.map(p => `<span>${esc(p)}</span>`).join('')}
      <button class="btn" data-start="${m.k}" style="margin-top:10px;padding:12px">${m.t} üben</button>${m.more || ''}</div>`).join('')}</div>
    <button class="btn primary" data-go="tests" style="margin-top:12px">📝 Probetests mit Ergebnis</button>
    <h2>Was du dafür brauchst</h2>
    <div class="statline"><span>B1-Wörter (Wortliste + Kurs)</span><span>${sure} von ${words.length} sicher</span></div>
    ${bar([[sure, 'var(--good)']], words.length)}
    <div class="row" style="margin-top:10px"><button class="btn" data-start="vocab">10 Wörter</button><button class="btn" data-go="grammar">Grammatik</button></div>
    <p class="small muted" style="margin-top:14px">Tipp: Lesen und Hören bringen 150 der 225 schriftlichen Punkte. Wenn du dort sicher bist, gleicht das einen schwächeren Brief aus. Für den Brief gilt: alle vier Leitpunkte, feste Anrede und Gruß.</p>`;
}

/* --- telc Deutsch B1: exam-format parts (data/telc.json) --- */
const TELC_MODS = {
  lesen: { t: 'Leseverstehen', ks: ['lesen1', 'lesen2', 'lesen3'], time: '90 Min. mit Sprachbausteinen', pts: 75 },
  sb: { t: 'Sprachbausteine', ks: ['sb1', 'sb2'], time: 'in den 90 Min. Lesen', pts: 30 },
  sb2m: { t: 'Wortbank-Mini', ks: ['sb2m', 'sb2m'], time: '2 kurze Texte', pts: 15 }, // training only, not part of the exam
  hoeren: { t: 'Hörverstehen', ks: ['hoeren1', 'hoeren2', 'hoeren3'], time: 'ca. 30 Min.', pts: 75 }
};
const TELC_QUICK = ['lesen2', 'sb1', 'sb2m', 'hoeren1', 'hoeren3']; // short enough for the daily mix
function telcPart(k) {
  const list = DATA.telc.parts.map((c, i) => ({ c, i })).filter(x => x.c.k === k);
  if (!list.length) return null;
  const seen = S.seen.telc || {};
  const min = Math.min(...list.map(x => seen[x.i] || 0));
  const x = pickRandom(list.filter(x => (seen[x.i] || 0) === min));
  markSeen('telc', x.i);
  return { t: 'telc', c: x.c, i: x.i };
}
function telcModule(m) { return TELC_MODS[m].ks.map(telcPart).filter(Boolean); }
const nl2p = s => String(s).split('\n').map(l => `<p style="margin:4px 0">${l}</p>`).join(''); // trusted app text, may hold <b>
function vTelc(c) {
  if (c.k.startsWith('sb2')) return vGapText(c);
  const plays = {};
  const items = c.clips ? c.clips.flatMap(cl => cl.items) : c.items;
  let n = c.n0 - 1;
  const itemHtml = it => {
    const no = ++n, id = 'ti' + no;
    const ctl = it.o
      ? `<div class="tchoices">${it.o.map((o, k) => `<label class="opt" style="margin-top:6px;display:flex;gap:8px;align-items:flex-start"><input type="radio" name="${id}" value="${k}" style="width:auto;margin-top:4px"><span>${it.o.length > 2 ? 'abc'[k] + ') ' : ''}${esc(o)}</span></label>`).join('')}</div>`
      : `<select name="${id}" style="margin-top:6px"><option value="">–</option>${c.opts.map((o, k) => `<option value="${k}">${esc(o)}</option>`).join('')}</select>`;
    return `<div class="titem" data-n="${no}" style="margin-top:14px"><b>${no}.</b> ${esc(it.q)}${ctl}<div class="tfb small"></div></div>`;
  };
  const body = c.clips
    ? c.clips.map((cl, ci) => `<div style="margin-top:16px;border-top:1px solid var(--line);padding-top:10px">
        <div class="row"><button class="btn" data-play="${ci}">🔊 ${c.clips.length > 1 ? 'Text ' + (ci + 1) : 'Abspielen'} <span class="muted small" id="pc${ci}">(0/${c.plays})</span></button></div>
        ${cl.items.map(itemHtml).join('')}
        <details class="ttr" style="display:none;background:var(--card2)"><summary class="small">Transkript</summary>${cl.lines.map(l => `<p class="small"><b>${esc(l.sp)}:</b> ${esc(l.t)}</p>`).join('')}</details></div>`).join('')
    : `${c.text ? `<div style="font-size:16px;background:var(--card2);padding:12px 14px;border-radius:14px;margin-top:10px">${nl2p(c.text)}</div>` : ''}
       ${c.opts && !c.text ? `<div style="font-size:15px;background:var(--card2);padding:12px 14px;border-radius:14px;margin-top:10px">${c.opts.map(o => `<p style="margin:3px 0">${esc(o)}</p>`).join('')}</div>` : ''}
       ${items.map(itemHtml).join('')}`;
  $app.innerHTML = frame(`<div class="body" style="justify-content:flex-start">
    <p class="small muted">${esc(c.intro)} ${c.plays ? `In der Prüfung hörst du jeden Text <b>${c.plays === 1 ? 'nur einmal' : 'zweimal'}</b>.` : ''}</p>
    ${body}<div id="fb"></div>
    <button class="btn primary actions" id="chk">Auswerten</button></div>`, `telc B1 · ${c.mod} · ${items.length * c.w} Punkte`);
  document.querySelectorAll('[data-play]').forEach(b => b.onclick = () => {
    const ci = +b.dataset.play; plays[ci] = (plays[ci] || 0) + 1;
    document.getElementById('pc' + ci).textContent = `(${plays[ci]}/${c.plays})`;
    playLines(c.clips[ci].lines, 1.0);
  });
  document.getElementById('chk').onclick = function () {
    stopSpeech();
    let ok = 0;
    document.querySelectorAll('.titem').forEach((el, j) => {
      const it = items[j], v = (el.querySelector('input:checked') || el.querySelector('select') || {}).value;
      const right = v !== undefined && v !== '' && +v === it.a; if (right) ok++;
      const ans = it.o ? (it.o.length > 2 ? 'abc'[it.a] + ') ' : '') + it.o[it.a] : c.opts[it.a];
      el.querySelector('.tfb').innerHTML = right ? '<span style="color:var(--good)">✓ richtig</span>' : `<span style="color:var(--bad)">✗ Lösung: ${esc(ans)}</span>`;
      if (session.test && !right) session.missed.push(`${c.mod}, Nr. ${el.dataset.n}: ${it.q.length > 90 ? it.q.slice(0, 90) + ' …' : it.q} → ${ans}`);
      el.querySelectorAll('input,select').forEach(x => x.disabled = true);
    });
    session.max += items.length * c.w; session.pts += ok * c.w;
    document.querySelectorAll('.ttr').forEach(d => d.style.display = '');
    document.getElementById('fb').innerHTML = `<div class="feedback"><b>${ok} von ${items.length} richtig</b> · ${String(ok * c.w).replace('.', ',')} von ${String(items.length * c.w).replace('.', ',')} Punkten${ok / items.length >= 0.6 ? ' ✅' : ' (Ziel: 60 %)'}</div>
      <button class="btn primary actions" id="nx">Weiter</button>`;
    this.remove();
    document.getElementById('nx').onclick = () => next(ok / items.length >= 0.6);
  };
}

/* --- Hören im Prüfungsformat (Goethe format, kept for later): text hidden, questions after listening --- */
function vHb1(c) {
  let qi = 0, score = 0, plays = 0;
  const max = c.mod === 'Hören 2' || c.mod === 'Hören 3' ? 1 : 2;
  const head = () => `<p class="small muted">${esc(c.intro || 'Hör den Text und beantworte die Fragen.')} In der Prüfung hörst du ihn <b>${max === 1 ? 'einmal' : 'zweimal'}</b>.</p>
    <div class="row" style="margin:10px 0"><button class="btn" id="hp">🔊 Abspielen <span class="muted small" id="hpn">(${plays}/${max})</span></button><button class="btn ghost" id="hs">🐢 Langsam</button></div>
    <p style="margin-top:12px;font-weight:600">${esc(c.q[qi].q)}</p>`;
  const wire = () => {
    document.getElementById('hp').onclick = () => { plays++; document.getElementById('hpn').textContent = `(${plays}/${max})`; playLines(c.lines, 1.0); };
    document.getElementById('hs').onclick = () => playLines(c.lines, 0.8);
  };
  const show = () => {
    mc({
      tag: `Hören (Prüfung) · Frage ${qi + 1}/${c.q.length}`,
      head: head(), options: c.q[qi].o, answer: c.q[qi].a,
      after: qi === c.q.length - 1 ? `<details style="background:var(--card2);margin-top:10px"><summary class="small">Transkript</summary>${c.lines.map(l => `<p class="small"><b>${esc(l.sp)}:</b> ${esc(l.t)}</p>`).join('')}</details>` : '',
      onDone: ok => { if (ok) score++; qi++; if (qi < c.q.length) show(); else next(score === c.q.length); }
    });
    wire();
  };
  show();
  setTimeout(() => { plays++; const n = document.getElementById('hpn'); if (n) n.textContent = `(${plays}/${max})`; playLines(c.lines, 1.0); }, 300);
}

/* --- Mission des Tages --- */
function todaysMission() {
  const pool = (DATA.missions || []).filter(m => !m.wk || m.wk <= S.settings.week);
  if (!pool.length) return null;
  const cur = pool.filter(m => m.wk === S.settings.week);
  const list = cur.length ? cur : pool;
  const seed = [...today()].reduce((a, ch) => a * 31 + ch.charCodeAt(0) | 0, 7);
  return list[Math.abs(seed) % list.length];
}
function missionCard() {
  const m = todaysMission(); if (!m) return '';
  const done = (S.missions || {})[today()];
  return `<div class="tile" style="min-height:0;margin-bottom:12px;${done ? 'opacity:.6' : ''}">
    <span style="text-transform:uppercase;letter-spacing:.06em;font-size:12px">🎯 Mission des Tages</span>
    <b style="margin:6px 0;font-weight:500">${esc(m.t)}</b>
    <details><summary class="small muted">English</summary><p class="small">${esc(m.en)}</p></details>
    <label class="small" style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="mission" style="width:auto" ${done ? 'checked' : ''}> Erledigt</label></div>`;
}
document.addEventListener('change', e => { if (e.target.id === 'mission') { (S.missions ||= {})[today()] = e.target.checked; save(); home(); } });

function stopSpeech() { if ('speechSynthesis' in window) speechSynthesis.cancel(); }

/* ---------- import ---------- */
function parseQuizlet(text, termSep, cardSep) {
  const ts = termSep === 'tab' ? '\t' : termSep === 'comma' ? ',' : termSep;
  const cs = cardSep === 'newline' ? /\r?\n/ : cardSep === 'semicolon' ? ';' : cardSep;
  return text.split(cs).map(l => l.trim()).filter(Boolean).map(line => {
    const at = line.indexOf(ts); if (at < 0) return null;
    const front = line.slice(0, at).trim(), back = line.slice(at + ts.length).trim();
    const fm = front.match(/^(.+?)\s+[—–-]\s+(.+)$/);
    const slash = back.indexOf(' / ');
    return { w: fm ? fm[1] : front, s: fm ? fm[2] : '', m: slash >= 0 ? back.slice(0, slash) : back, x: slash >= 0 ? back.slice(slash + 3) : '' };
  }).filter(Boolean);
}
function importView() {
  $app.innerHTML = `
    <div class="top"><button class="iconbtn" data-go="home" aria-label="Zurück">←</button><h1 style="flex:1">Quizlet-Import</h1></div>
    <div class="stack" style="margin-top:14px">
      <p class="small muted">In Quizlet: Set öffnen → ⋯ → <b>Exportieren</b> → Text kopieren und hier einfügen. Vorne „Wort – Beispielsatz“, hinten „Bedeutung / Wortbildung“ wird automatisch erkannt.</p>
      <input id="name" placeholder="Name des Stapels, z. B. Verb Roots">
      <textarea id="txt" style="min-height:180px" placeholder="die Ermäßigung – Studenten bekommen eine Ermäßigung.&#9;discount, reduction / er- + mäßig (moderate) + -ung → making it moderate"></textarea>
      <div class="row">
        <label class="small">Zwischen Begriff &amp; Definition<select id="ts"><option value="tab">Tab (Standard)</option><option value="comma">Komma</option></select></label>
        <label class="small">Zwischen Karten<select id="cs"><option value="newline">Neue Zeile (Standard)</option><option value="semicolon">Semikolon</option></select></label>
      </div>
      <div id="pv"></div>
      <button class="btn primary" id="imp">Importieren</button>
    </div>
    <h2>Deine Stapel</h2>
    <div id="decks">${S.decks.length ? S.decks.map(d => `
      <div class="statline"><span>${esc(d.name)} <span class="muted">(${d.cards.length})</span></span>
      <span><label class="small"><input type="checkbox" data-on="${d.id}" ${d.on !== false ? 'checked' : ''} style="width:auto"> aktiv</label>
      <button class="speak small" data-del="${d.id}">🗑</button></span></div>`).join('') : '<p class="muted small">Noch keine eigenen Stapel.</p>'}</div>`;
  const preview = () => {
    const cards = parseQuizlet(document.getElementById('txt').value, document.getElementById('ts').value, document.getElementById('cs').value);
    document.getElementById('pv').innerHTML = cards.length ? `<p class="small muted">${cards.length} Karten erkannt. Erste: <b>${esc(cards[0].w)}</b>${cards[0].s ? ' · ' + esc(cards[0].s) : ''} → ${esc(cards[0].m)}${cards[0].x ? ' · <i>' + esc(cards[0].x) + '</i>' : ''}</p>` : '';
    return cards;
  };
  ['txt', 'ts', 'cs'].forEach(id => document.getElementById(id).oninput = preview);
  document.getElementById('imp').onclick = () => {
    const cards = preview(); if (!cards.length) return toast('Keine Karten erkannt');
    S.decks.push({ id: Date.now().toString(36), name: document.getElementById('name').value.trim() || 'Mein Stapel', cards, on: true });
    save(); toast(`${cards.length} Karten importiert`); importView();
  };
  document.querySelectorAll('[data-on]').forEach(b => b.onchange = () => { S.decks.find(d => d.id === b.dataset.on).on = b.checked; save(); });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (confirm('Stapel löschen?')) { S.decks = S.decks.filter(d => d.id !== b.dataset.del); save(); importView(); } });
}

/* ---------- settings ---------- */
function settingsView() {
  const days = Object.keys(S.days).length, total = Object.values(S.days).reduce((a, d) => a + d.n, 0);
  $app.innerHTML = `
    <div class="top"><button class="iconbtn" data-go="home" aria-label="Zurück">←</button><h1 style="flex:1">Einstellungen</h1></div>
    <div class="stack" style="margin-top:14px">
      <label>Bundesland (für die 10 Landesfragen im Einbürgerungstest)
        <select id="st">${Object.entries(STATES).map(([k, v]) => `<option value="${k}" ${k === S.settings.state ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Fokus
        <select id="focus"><option value="b1" ${b1Focus() ? 'selected' : ''}>B1-Prüfung: neue Wörter bis B1 zuerst</option><option value="all" ${b1Focus() ? '' : 'selected'}>Alles: auch B2/C1-Wörter</option></select></label>
      <div class="row"><label>Termin telc B1<input type="date" id="b1d" value="${esc(S.settings.b1Date)}"></label>
        <label>Termin Einbürgerungstest<input type="date" id="lidd" value="${esc(S.settings.lidDate)}"></label></div>
      <label>Lernwoche (1–12, steuert die Themen im Mix)
        <select id="wk">${Array.from({ length: 12 }, (_, i) => i + 1).map(n => `<option ${n === S.settings.week ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Aufgaben pro Mix
        <select id="mix">${[5, 6, 8, 10].map(n => `<option ${n === S.settings.mix ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Sprechtempo der Vorlesestimme
        <select id="rate">${[[0.8, 'Langsam'], [0.95, 'Normal'], [1.1, 'Schnell']].map(([v, l]) => `<option value="${v}" ${v === S.settings.rate ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="btn ghost" id="test">🔊 Stimme testen</button>
    </div>
    <h2>Statistik</h2>
    <div class="statline"><span>Lerntage</span><b>${days}</b></div>
    <div class="statline"><span>Aufgaben insgesamt</span><b>${total}</b></div>
    <div class="statline"><span>Karten in Wiederholung</span><b>${Object.keys(S.srs).length}</b></div>
    <h2>Sicherung</h2>
    <p class="small muted">Dein Fortschritt wird nur auf diesem Gerät gespeichert. Exportiere ab und zu eine Sicherung.</p>
    <div class="row"><button class="btn" id="exp">Exportieren</button><button class="btn" id="impb">Wiederherstellen</button></div>
    <input type="file" id="file" accept="application/json" hidden>
    <p class="small muted" style="margin-top:24px">Fragen „Leben in Deutschland“: offizieller Fragenkatalog des BAMF (ohne Bildfragen). Prüfungsformat: telc Deutsch B1 (eigene Übungstexte, kein offizielles Material).</p>`;
  document.getElementById('st').onchange = e => { S.settings.state = e.target.value; save(); };
  document.getElementById('focus').onchange = e => { S.settings.focus = e.target.value; save(); };
  document.getElementById('b1d').onchange = e => { S.settings.b1Date = e.target.value; save(); };
  document.getElementById('lidd').onchange = e => { S.settings.lidDate = e.target.value; save(); };
  document.getElementById('wk').onchange = e => { S.settings.week = +e.target.value; save(); };
  document.getElementById('mix').onchange = e => { S.settings.mix = +e.target.value; save(); };
  document.getElementById('rate').onchange = e => { S.settings.rate = +e.target.value; save(); };
  document.getElementById('test').onclick = () => say('Hallo! Schön, dass du heute Deutsch lernst.');
  document.getElementById('exp').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: 'application/json' }));
    a.download = `deutsch-2min-${today()}.json`; a.click();
  };
  document.getElementById('impb').onclick = () => document.getElementById('file').click();
  document.getElementById('file').onchange = async e => {
    try { const s = JSON.parse(await e.target.files[0].text()); if (!s.srs) throw 0; localStorage.setItem('d2m', JSON.stringify(s)); S = load(); toast('Wiederhergestellt'); settingsView(); }
    catch { toast('Datei nicht lesbar'); }
  };
}

/* ---------- routing ---------- */
document.addEventListener('click', e => {
  const s = e.target.closest('[data-start]'); if (s) return startSession(s.dataset.start);
  const g = e.target.closest('[data-go]'); if (!g) return;
  clearInterval(window._tick);
  ({ home, settings: settingsView, import: importView, progress: progressView, grammar: grammarHome, lid: lidHome, exam: examView, tests: testsView, fehler: () => drill('fehler'), gaps: gapsHome, wortbank: () => drill('wortbank'), daword: () => drill('daword'), schreib: schreibHome, words: wordsView })[g.dataset.go]();
});

async function boot() {
  $app.innerHTML = '<p class="muted">Lädt …</p>';
  const get = f => fetch(`data/${f}.json`).then(r => r.json());
  const [vocab, decode, lid, tasks, missions, workbook, grammar, lessons, telc, schreiben] = await Promise.all(['vocab', 'decode', 'lid', 'tasks', 'missions', 'workbook', 'grammar', 'lessons', 'telc', 'schreiben'].map(get));
  DATA = { vocab, decode, lid, tasks, missions, workbook, grammar, lessons, telc, schreiben };
  // Exam focus = telc B1: drop Goethe-format tasks (mod "Lesen 1" … "Sprechen 3") from the pools, add telc letters and speaking.
  for (const k of ['lesen', 'schreiben', 'sprechen']) tasks[k] = tasks[k].filter(x => !x.mod);
  tasks.schreiben.push(...telc.letters); tasks.sprechen.push(...telc.sprechen);
  if (!S.settings.b1Date) { S.settings.b1Date = '2027-01-16'; save(); }
  linkLessons();
  seedLearned();
  home();
  if (new URLSearchParams(location.search).get('start') === 'mix') startSession('mix');
}
boot();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
