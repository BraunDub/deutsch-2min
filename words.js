/* Wörterbuch: search every word in German or English. Looks in Braun's own Quizlet decks, all built-in cards
   (every week and level) and data/dictionary.json, an offline dictionary of about 29,000 common words
   (Ding dictionary, TU Chemnitz, GPL; built by tools/build_dictionary.py). */
'use strict';

const WD_MAX = 40; // results shown per search
const WD_KIND = { v: 'Verb', adj: 'Adjektiv', adv: 'Adverb', prep: 'Präposition', conj: 'Konjunktion', pron: 'Pronomen', num: 'Zahl', interj: 'Ausruf', art: 'Artikel', pl: 'Plural' };
let wdDict = null;   // rows of data/dictionary.json, loaded the first time the page opens
let wdIndex = null;  // searchable entries, rebuilt each time the page opens (own decks can change)
let wdQuery = '';

/* ---------- index ---------- */
const wdFold = s => plainDe(String(s || '')).toLowerCase(); // schön = schoen
const wdFlat = s => String(s || '').toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss'); // schön = schon, ranked lower
const wdBare = s => String(s || '').replace(/^(der\/die|der\/das|die\/das|der|die|das|\(sich\)|sich)\s+(?=\S)/i, '');
const wdTokens = s => s.split(/[^a-z0-9äöüß'-]+/).filter(Boolean);
/* "to house; home (for sb.)" -> ["house", "home"] */
const wdGlosses = m => String(m || '').toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[;,|/]|\s=\s/).map(g => g.replace(/\b(sth|sb)\b\.?('s)?/g, ' ').replace(/[.!?]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(to|the|a|an) (?=\S)/, '')).filter(Boolean);

function wdEntry(e) {
  const heads = e.w.split(' / ').map(wdBare); // "der Hausarzt / die Hausärztin"
  const extra = [e.pl, ...String(e.f || '').split(/,\s*/)].filter(Boolean).map(x => wdBare(x.replace(/^(hat|ist|hat\/ist|ist\/hat)\s+/, '')));
  e.de = heads.map(wdFold); e.flat = heads.map(wdFlat);
  e.forms = extra.map(wdFold);
  if (e.kind === 'v' || /^to /.test(e.m)) heads.forEach(h => { // regular forms, only for searching: kaufte, gekauft
    const st = (h.match(/^([a-zäöüß]{2,})en$/) || [])[1]; if (!st) return;
    const t = /[td]$/.test(st) ? 'et' : 't';
    e.forms.push(...[st + 'e', st + t, st + t + 'e', st + t + 'en', st + (t === 'et' ? 'est' : 'st'), 'ge' + st + t].map(wdFold).filter(f => !e.forms.includes(f)));
  });
  e.en = wdGlosses(e.m); e.enMore = (e.more || []).flatMap(wdGlosses);
  return e;
}
function wdBuild() {
  const cards = [
    ...S.decks.flatMap(d => d.cards.map((c, i) => ({ ...c, k: `u:${d.id}:${i}`, deck: d.name }))),
    ...DATA.vocab.map(c => ({ ...c, k: 'v:' + c.w }))
  ].map(c => ({ ...c, card: true, zipf: 5 }));
  // A dictionary word that is also a card is shown once: the card, with the dictionary meanings added.
  const byWord = new Map();
  cards.forEach(c => c.w.split(' / ').forEach(h => { const k = wdBare(h).split(/\s+(?=[+(])/)[0].toLowerCase(); if (!byWord.has(k)) byWord.set(k, []); byWord.get(k).push(c); }));
  const out = [];
  for (const [w, kind, pl, f, senses, zipf] of wdDict || []) {
    const noun = /^[A-ZÄÖÜ]/.test(w), art = noun && /^(der|die|das)/.test(kind) ? kind : '';
    const refl = w.startsWith('sich ');
    const same = (byWord.get(wdBare(w).toLowerCase()) || []).filter(c => {
      if (kind === 'v' && !c.w.startsWith('(sich)') && c.w.startsWith('sich ') !== refl) return false; // unterhalten is not sich unterhalten
      const arts = c.w.split(' / ').map(h => (h.match(/^(der|die|das)\s/) || [])[1]).filter(Boolean);
      return noun ? arts.length && (!art || art.split('/').some(a => arts.includes(a))) : !arts.length;
    });
    if (same.length) {
      same.forEach(c => { c.zipf = Math.max(zipf, c.dz || 0); c.dz = c.zipf; (c.more ||= []).push(senses); if (!c.pl && pl) c.pl = `die ${pl}`; if (!c.f && f) c.f = f; });
      continue;
    }
    out.push({ w: art ? `${art} ${w}` : w, m: senses, pl: pl ? `die ${pl}` : '', f, kind, zipf });
  }
  wdIndex = [...cards, ...out].map(wdEntry);
}

/* ---------- search ---------- */
/* Lower is better: 0 exact, 1 other form of the word, 2 starts with it, 3 whole word inside, 4 word start inside, 6 anywhere. */
function wdScoreDe(e, q, flat) {
  if (e.de.includes(q)) return 0;
  if (e.forms.includes(q)) return 0.8;
  if (e.flat.includes(flat)) return 1.2;
  let best = Infinity;
  for (const h of [...e.de, ...e.flat]) {
    const i = h.indexOf(h === e.de[0] ? q : flat); if (i < 0) continue;
    const whole = wdTokens(h).includes(q);
    best = Math.min(best, whole ? 1.5 : i === 0 ? 2 + Math.min(1, (h.length - q.length) / 12) : q.length > 2 ? 4.5 : Infinity);
  }
  if (best > 3 && q.length > 2 && e.forms.some(f => f.startsWith(q))) best = 3;
  return best;
}
function wdScoreEn(e, q) {
  let best = Infinity;
  [...e.en, ...e.enMore].forEach((g, i) => {
    const late = Math.min(1.5, i * 0.25 + (i >= e.en.length ? 0.5 : 0)); // the first meanings count most
    if (g === q) best = Math.min(best, late);
    else if (` ${g} `.includes(` ${q} `)) best = Math.min(best, 2 + late + Math.min(1, (g.length - q.length) / 30));
    else if (g.startsWith(q)) best = Math.min(best, 2.6 + late);
    else if (q.length > 2 && ` ${g}`.includes(` ${q}`)) best = Math.min(best, 3.6 + late);
  });
  return best;
}
function wdSearch(input) {
  const raw = String(input || '').trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, ''); if (!raw) return [];
  const de = wdFold(wdBare(raw)), flat = wdFlat(wdBare(raw)), en = raw.toLowerCase().replace(/’/g, "'").replace(/^(to|the|a|an) (?=\S)/, '');
  const hits = [];
  for (const e of wdIndex) {
    const s = Math.min(wdScoreDe(e, de, flat), wdScoreEn(e, en));
    if (s < Infinity) hits.push([s - e.zipf * 0.25 - (e.card ? 0.2 : 0), e]);
  }
  return hits.sort((a, b) => a[0] - b[0]).map(h => h[1]);
}
/* Nothing found: the closest German words, for typos like "Farrad" or "Schprache". */
function wdNear(input) {
  const q = wdFold(wdBare(input.trim())); if (q.length < 4) return [];
  const max = q.length < 7 ? 1 : 2, out = [];
  for (const e of wdIndex) for (const h of [e.de[0], ...e.forms]) {
    if (Math.abs(h.length - q.length) > max) continue;
    const d = wdDistance(q, h, max);
    if (d <= max) { out.push([d - e.zipf * 0.1, e]); break; }
  }
  return out.sort((a, b) => a[0] - b[0]).slice(0, 5).map(x => x[1]);
}
function wdDistance(a, b, max) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...cur) > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/* ---------- page ---------- */
const wdShort = m => { const p = String(m).split(' | '); return p.slice(0, 3).join(' · ') + (p.length > 3 ? ' …' : ''); };
const wdSenses = m => { const p = m.split(' | '); return p.length > 1 ? `<ol class="wd-senses">${p.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : `<p>${esc(m)}</p>`; };
function wdRow(e, i) {
  const r = e.card && srsGet(e.k);
  const state = !e.card ? '' : `<span class="wd-tag">${r ? (r.b >= 3 ? 'sicher' : 'im Lernen') : 'Karte'}</span>`;
  return `<details class="wd" data-i="${i}"><summary><span class="wd-w">${esc(e.w)}</span>${state}<span class="wd-m">${esc(e.card ? e.m : wdShort(e.m))}</span></summary><div class="wd-body"></div></details>`;
}
function wdDetail(e) {
  const rows = e.card ? extras(e) : `<div class="small">${[['Wortart', WD_KIND[e.kind]], ['Plural', e.pl], ['Formen', e.f]].filter(r => r[1]).map(([k, v]) => `<div class="statline"><span class="muted">${k}</span><span>${esc(v)}</span></div>`).join('')}</div>`;
  return `<button class="speak" data-say aria-label="Vorlesen">🔊</button>
    ${e.card ? '' : wdSenses(e.m)}
    ${e.s ? `<p class="sentence" style="font-size:17px">${esc(e.s)}</p>` : ''}
    ${e.x ? `<div class="morph" style="font-size:15px">${esc(e.x)}</div>` : ''}
    ${rows}
    ${e.more ? `<p class="small muted" style="margin-top:10px">Alle Bedeutungen</p><div class="small">${wdSenses([...new Set(e.more)].join(' | '))}</div>` : ''}`;
}
function wdRender() {
  const out = document.getElementById('wdout'); if (!out) return;
  if (!wdQuery.trim()) { out.innerHTML = `<p class="small muted">${wdIndex.length.toLocaleString('de-DE')} Wörter, auch offline. Zum Beispiel: <button class="chip" data-q="Bahnhof">Bahnhof</button><button class="chip" data-q="to apply">to apply</button><button class="chip" data-q="ging">ging</button></p>`; return; }
  let hits = wdSearch(wdQuery), note = '';
  if (!hits.length) { hits = wdNear(wdQuery); note = hits.length ? 'Nichts gefunden. Meintest du:' : ''; }
  const total = hits.length; hits = hits.slice(0, WD_MAX);
  const q = encodeURIComponent(wdQuery.trim());
  out.innerHTML = `${note ? `<p class="small muted">${note}</p>` : ''}${total ? '' : '<p class="muted">Nichts gefunden.</p>'}
    ${hits.map(wdRow).join('')}
    ${total > WD_MAX ? `<p class="small muted">Die besten ${WD_MAX} von ${total} Treffern. Tippe mehr Buchstaben für genauere Ergebnisse.</p>` : ''}
    <p class="small muted" style="margin-top:14px">Online nachschlagen: <a href="https://www.dict.cc/?s=${q}" target="_blank" rel="noopener">dict.cc</a> · <a href="https://www.dwds.de/wb/${q}" target="_blank" rel="noopener">DWDS</a></p>`;
  out.querySelectorAll('.wd').forEach(d => d.ontoggle = () => {
    const body = d.querySelector('.wd-body'), e = hits[+d.dataset.i];
    if (!d.open || body.innerHTML) return;
    body.innerHTML = wdDetail(e);
    body.querySelector('[data-say]').onclick = () => say(e.s ? `${e.w}. ${e.s}` : e.w);
  });
}
async function wordsView() {
  $app.innerHTML = `
    <div class="top"><button class="iconbtn" data-go="home" aria-label="Zurück">←</button><h1 style="flex:1">Wörterbuch</h1></div>
    <input id="wdq" type="search" value="${esc(wdQuery)}" placeholder="Deutsch oder Englisch …" aria-label="Wort suchen" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" style="margin:14px 0 6px">
    <div id="wdout"><p class="muted small">Lädt …</p></div>
    <p class="small muted" style="margin-top:auto;padding-top:20px">Wörterbuch: <a href="https://dict.tu-chemnitz.de/" target="_blank" rel="noopener">Ding / BEOLINGUS</a>, TU Chemnitz (GPL). Karten mit Beispielsätzen aus dieser App.</p>`;
  const box = document.getElementById('wdq'); box.focus({ preventScroll: true });
  let wait = null;
  box.oninput = () => { wdQuery = box.value; clearTimeout(wait); wait = setTimeout(() => wdIndex && wdRender(), 80); };
  document.getElementById('wdout').onclick = e => { const c = e.target.closest('[data-q]'); if (c) { box.value = wdQuery = c.dataset.q; wdRender(); } };
  if (!wdDict) {
    try { wdDict = await fetch('data/dictionary.json').then(r => { if (!r.ok) throw 0; return r.json(); }); }
    catch { toast('Großes Wörterbuch nicht geladen. Suche nur in deinen Karten.'); }
  }
  wdBuild(); wdRender();
}
