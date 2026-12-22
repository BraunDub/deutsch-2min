/* Mini-Schreiben: short typed writing drills, one pattern per round (data/schreiben.json).
   Each answer is a whole sentence, checked strictly for capitals and spelling like the telc exam
   (ae, oe, ue, ss are accepted for ä, ö, ü, ß), with "Fast!" feedback when only those are off. Missed sentences come back more often. */
'use strict';

const SD_ROUND = 5;
const sdSets = () => (DATA.schreiben && DATA.schreiben.sets) || [];
const sdAll = () => sdSets().flatMap(s => s.items.map(it => ({ it, set: s })));
const sdSetOf = id => sdSets().find(s => s.items.some(it => it.id === id));

/* ---------- checking ---------- */
const sdClean = s => String(s || '').replace(/[\u2018\u2019\u201A`´]/g, "'").replace(/[\u201C\u201D\u201E]/g, '"')
  .replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').trim();
const sdLoose = s => sdClean(s).replace(/[,;:]/g, '').replace(/[.!?]+$/, '').replace(/\.(?= )/g, '').trim(); // ignore commas and end marks
const sdFold = s => sdLoose(s).toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u').replace(/ß/g, 'ss').replace(/sch/g, 'sh');

/* Returns { ok, level: 'exact' | 'punct' | 'case' | 'spell' | 'wrong', best } */
function sdCheck(input, answers) {
  const got = sdClean(input);
  if (!got) return { ok: false, level: 'wrong', best: answers[0] };
  const typed = a => toUmlauts(got, a);
  for (const a of answers) if (sdClean(a) === typed(a)) return { ok: true, level: 'exact', best: a };
  for (const a of answers) if (sdLoose(a) === sdLoose(typed(a))) return { ok: true, level: 'punct', best: a };
  for (const a of answers) if (sdLoose(a).toLowerCase() === sdLoose(typed(a)).toLowerCase()) return { ok: false, level: 'case', best: a };
  for (const a of answers) if (sdFold(a) === sdFold(got)) return { ok: false, level: 'spell', best: a };
  const best = answers.map(a => [a, sdDist(sdWords(a), sdWords(typed(a)))]).sort((x, y) => x[1] - y[1])[0][0];
  return { ok: false, level: 'wrong', best };
}
const sdWords = s => sdClean(s).split(' ').filter(Boolean);
const sdBare = w => w.replace(/[,.!?;:]+$/, '');
function sdLcs(a, b) { // word-level LCS table, comparing words without trailing punctuation
  const m = a.length, n = b.length, t = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) t[i][j] = sdBare(a[i]) === sdBare(b[j]) ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  return t;
}
const sdDist = (a, b) => a.length + b.length - 2 * sdLcs(a, b)[0][0];
/* Marks the words that differ: yours (red) and the model answer (green). */
function sdDiff(got, best) {
  const shown = sdWords(got), a = sdWords(toUmlauts(got, best)), b = sdWords(best), t = sdLcs(a, b), keepA = new Set(), keepB = new Set();
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (sdBare(a[i]) === sdBare(b[j])) { keepA.add(i++); keepB.add(j++); } else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++;
  }
  return {
    mine: shown.map((w, i) => keepA.has(i) ? esc(w) : `<span class="sd-bad">${esc(w)}</span>`).join(' '),
    right: b.map((w, i) => keepB.has(i) ? esc(w) : `<b class="sd-good">${esc(w)}</b>`).join(' ')
  };
}

/* ---------- stats & picking (same weighting as Meine Fehler) ---------- */
function sdRecord(id, ok) { const s = (S.sd ||= {})[id] ||= { ok: 0, miss: 0 }; if (ok) s.ok++; else s.miss++; save(); }
/* An item's `f` in the data multiplies its weight, for slips that keep coming back in the letters. */
const sdWeight = it => { const s = (S.sd || {})[it.id]; return (it.f || 1) * (s ? (1 + 3 * s.miss) / (1 + 2 * s.ok) : 3); };
const sdIsWeak = id => { const s = (S.sd || {})[id]; return !!s && s.miss > s.ok; };
function sdPickN(pool, n, avoid) {
  let left = pool.filter(x => !(avoid || []).includes(x.it.id)); if (left.length < n) left = pool.slice();
  const out = [];
  while (out.length < n && left.length) {
    let r = Math.random() * left.reduce((a, x) => a + sdWeight(x.it), 0), k = left.length - 1;
    for (let i = 0; i < left.length; i++) { r -= sdWeight(left[i].it); if (r <= 0) { k = i; break; } }
    const [x] = left.splice(k, 1); out.push(x);
    left = left.filter(y => y.it.a[0] !== x.it.a[0]); // some letter lines are in two sets
  }
  return out;
}
/* One item for the 2-Minuten-Mix. The first mix of the day asks a `daily` line;
   after that every second mix takes it from the focus sets (`focus: true` in the data). */
function sdPick() {
  const daily = sdAll().filter(x => x.it.daily);
  if (daily.length && S.sdDaily !== today()) { S.sdDaily = today(); const x = sdPickN(daily, 1)[0]; S.sdMixLast = x.it.id; save(); return x; }
  const focus = sdAll().filter(x => x.set.focus);
  S.sdMix = (S.sdMix || 0) + 1;
  const x = sdPickN(focus.length && S.sdMix % 2 ? focus : sdAll(), 1, [...(S.sdLast || []), S.sdMixLast])[0];
  S.sdMixLast = x.it.id; save();
  return x;
}
function sdSetStats(set) {
  const st = S.sd || {}; let ok = 0, n = 0, weak = 0;
  set.items.forEach(it => { const s = st[it.id]; if (s) { ok += s.ok; n += s.ok + s.miss; if (s.miss > s.ok) weak++; } });
  return { ok, n, weak };
}
const sdWeakCount = () => sdAll().filter(x => sdIsWeak(x.it.id)).length;

/* ---------- one item: html + wiring (used by the rounds and by the mix) ---------- */
function sdPromptHtml(it, set) {
  const ctx = it.x ? `<p class="small muted" style="margin:0 0 6px">${esc(it.x)}</p>` : '';
  if (set.mode === 'start' && it.x) return `<p class="sentence" style="font-size:18px">${esc(it.x)} <u>${esc(it.p)}</u></p><p class="sd-start">Beginne mit: <b>${esc(it.s)}</b> …</p>`;
  if (set.mode === 'start') return `<p class="sentence" style="font-size:19px">${esc(it.p)}</p><p class="sd-start">Beginne mit: <b>${esc(it.s)}</b> …</p>`;
  if (set.mode === 'join') return `<p class="sentence" style="font-size:18px">${esc(it.x)}<br>${esc(it.p)}</p><p class="sd-start">Verbinde mit: <b>${esc(it.s)}</b></p>`;
  if (set.mode === 'en') return `${ctx}<p class="sentence" style="font-size:20px">🇬🇧 ${esc(it.p)}</p>`;
  return `${ctx}<p class="sentence sd-fix" style="font-size:19px">${esc(it.p)}</p>`;
}
function sdItemHtml(it, set) {
  return `<p class="small muted" style="margin:0 0 10px">${esc(set.task)}</p>${sdPromptHtml(it, set)}
    <textarea id="sdans" class="sd-input" rows="2" placeholder="Ganzen Satz schreiben …" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></textarea>
    <div id="fb"></div>
    <button class="btn primary actions" id="chk">Prüfen</button>`;
}
/* onDone(ok) is called when the learner moves on. */
function sdWire(it, onDone) {
  const ta = document.getElementById('sdans'), chk = document.getElementById('chk');
  ta.focus({ preventScroll: true });
  ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); chk.click(); } };
  chk.onclick = () => {
    if (!ta.value.trim()) return toast('Schreib zuerst den Satz');
    const r = sdCheck(ta.value, it.a);
    let ok = r.ok;
    sdRecord(it.id, ok);
    ta.disabled = true; ta.classList.add(ok ? 'right' : 'wrong');
    const d = sdDiff(ta.value, r.best);
    const head = {
      exact: '✅ Richtig!',
      punct: '✅ Richtig! <span class="small muted">Achte noch auf Komma und Satzzeichen.</span>',
      case: '🟡 Fast! Nur die <b>Groß- und Kleinschreibung</b> stimmt nicht. In der Prüfung zählt das als Fehler.',
      spell: '🟡 Fast! Prüfe die <b>Schreibung</b> (ä ö ü ß, sch, Großbuchstaben).',
      wrong: '❌ Noch nicht ganz.'
    }[r.level];
    const others = it.a.filter(a => a !== r.best);
    const real = r.level === 'exact' && sdClean(ta.value) !== sdClean(r.best); // typed with ae/oe/ue/ss: still show the real spelling
    document.getElementById('fb').innerHTML = `<p class="feedback">${head}</p>
      ${real ? `<p class="small muted">Mit Umlauten und ß: ${esc(r.best)}</p>` : ''}
      ${r.level === 'exact' ? '' : `<div class="morph sd-cmp"><div><span class="small muted">Du:</span> ${d.mine}</div><div style="margin-top:6px"><span class="small muted">Richtig:</span> ${d.right}</div></div>`}
      ${others.length ? `<p class="small muted" style="margin-top:6px">Auch richtig: ${others.map(esc).join(' · ')}</p>` : ''}
      <p class="small" style="margin-top:8px">${esc(it.w)}</p>${yourSlip(it)}
      ${r.level !== 'wrong' ? '' : '<button class="btn ghost small" id="sdmine" style="margin-top:8px;padding:8px">Meine Antwort war auch richtig</button>'}`;
    const mine = document.getElementById('sdmine');
    if (mine) mine.onclick = () => { const s = S.sd[it.id]; s.miss--; s.ok++; save(); ok = true; mine.remove(); toast('Als richtig gezählt'); };
    chk.textContent = 'Weiter →';
    chk.onclick = () => onDone(ok);
    chk.focus({ preventScroll: true });
  };
}

/* ---------- views ---------- */
function schreibHome() {
  stopSpeech();
  const weak = sdWeakCount();
  $app.innerHTML = `
    <div class="top"><button class="iconbtn" data-go="home" aria-label="Zurück">←</button><h1 style="flex:1">Mini-Schreiben</h1></div>
    <p class="small muted" style="margin:10px 0 14px">Kurze Schreibübungen: ${SD_ROUND} Sätze zu einem Muster, etwa 2 bis 3 Minuten. Du schreibst immer den ganzen Satz. Groß/klein und Schreibung zählen wie in der Prüfung. Ohne deutsche Tastatur geht auch ae, oe, ue und ss.</p>
    <button class="btn primary" id="sdmix">▶ Gemischt: deine schwächsten Sätze</button>
    <p class="muted small" style="text-align:center">${weak ? `${weak} Sätze noch schwach` : 'Aus allen Themen, Fehler kommen öfter'}</p>
    <div class="stack" style="margin-top:12px">${sdSets().map(s => { const st = sdSetStats(s); return `<button class="tile" data-sd="${s.id}" style="width:100%;min-height:0">
      <b>${s.focus ? '⭐ ' : ''}${esc(s.title)}</b><span>${esc(s.sub)} · ${s.items.length} Sätze${st.n ? ` · ${st.ok}/${st.n} richtig` : ''}${st.weak ? ` · ${st.weak} schwach` : ''}</span></button>`; }).join('')}</div>`;
  document.getElementById('sdmix').onclick = () => sdStart(null);
  document.querySelectorAll('[data-sd]').forEach(b => b.onclick = () => sdStart(b.dataset.sd));
}

let sdRound = null;
function sdStart(setId) {
  const set = setId && sdSets().find(s => s.id === setId);
  const pool = set ? set.items.map(it => ({ it, set })) : sdAll();
  const q = sdPickN(pool, SD_ROUND, set ? (S.sdLast || []) : []);
  sdRound = { setId, set, q, pos: 0, ok: 0, n: 0, again: new Set(), start: Date.now() };
  sdShow(true);
}
function sdShow(first) {
  const r = sdRound, { it, set } = r.q[r.pos];
  $app.innerHTML = `
    <div class="top">
      <button class="iconbtn" id="sdback" aria-label="Fertig">✕</button>
      <span class="muted small">${esc(r.set ? r.set.title : 'Gemischt · ' + set.title)}</span>
      <span class="pill">${r.pos + 1}/${r.q.length}</span>
    </div>
    <div class="progress"><i style="width:${(r.pos / r.q.length) * 100}%"></i></div>
    <details class="rule" ${first && r.set ? 'open' : ''}><summary>Regel</summary>${set.rule}</details>
    <div class="card" style="min-height:0;margin-top:12px"><div class="body" style="justify-content:flex-start">${r.pos >= SD_ROUND ? '<p class="small muted" style="margin:0 0 6px">↻ Noch einmal</p>' : ''}${sdItemHtml(it, set)}</div></div>`;
  document.getElementById('sdback').onclick = sdEnd;
  sdWire(it, ok => {
    r.n++; if (ok) r.ok++;
    recordItem(ok, 'sd');
    if (!ok && !r.again.has(it.id)) { r.again.add(it.id); r.q.push({ it, set }); } // one more try at the end of the round
    r.pos++;
    if (r.pos >= r.q.length) return sdFinish();
    sdShow(false);
  });
}
function sdFinish() {
  const r = sdRound, mins = fmtTime(Date.now() - r.start);
  S.sdLast = r.q.map(x => x.it.id); save();
  $app.innerHTML = `
    <div class="card done"><div class="body">
      <div class="big">${r.ok === r.n ? '🎉' : '✍️'}</div>
      <h1>${r.ok} von ${r.n} richtig</h1>
      <p class="muted">${r.set ? esc(r.set.title) : 'Gemischt'} · ${mins}</p>
      ${r.again.size ? `<p class="small" style="margin-top:10px">Diese Sätze kommen bald wieder:</p><ul class="small" style="text-align:left;padding-left:20px">${[...r.again].map(id => { const x = r.q.find(y => y.it.id === id).it; return `<li>${esc(x.a[0])}</li>`; }).join('')}</ul>` : ''}
    </div>
    <div class="stack actions">
      <button class="btn primary" id="sdagain">Noch eine Runde</button>
      <button class="btn ghost" id="sdhome">Andere Übung</button>
    </div></div>`;
  document.getElementById('sdagain').onclick = () => sdStart(r.setId);
  document.getElementById('sdhome').onclick = schreibHome;
}
function sdEnd() {
  const r = sdRound;
  if (r && r.n) toast(`${r.ok} von ${r.n} richtig`);
  schreibHome();
}

/* --- one Mini-Schreiben sentence inside the 2-Minuten-Mix --- */
function vSd(c) {
  $app.innerHTML = frame(`<div class="body" style="justify-content:flex-start">${sdItemHtml(c.it, c.set)}</div>`, `Mini-Schreiben · ${c.set.title}`);
  sdWire(c.it, ok => next(ok));
}
