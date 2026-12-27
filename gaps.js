/* Lückentexte: telc Sprachbausteine Teil 2. One connected text, one word bank for all gaps (data/telc.json, k sb2 and sb2m).
   Tap a gap, then a word. Each word fits once; tapping a filled gap puts its word back. */
'use strict';

const gapTexts = k => DATA.telc.parts.map((c, i) => ({ c, i })).filter(x => x.c.k === k);
const gapWord = o => o.replace(/^[a-o]\) /, '');

function vGapText(c) {
  const fill = c.items.map(() => null); // index into c.opts per gap
  let active = 0;
  const text = nl2p(c.text).replace(/<b>\((\d+)\)<\/b>/g, (_, n) => `<button class="tgap" data-g="${n - c.n0}"></button>`);
  $app.innerHTML = frame(`<div class="body" style="justify-content:flex-start">
    <p class="small muted">Tippe auf eine Lücke und dann auf ein Wort. Jedes Wort passt nur einmal, ${c.opts.length - c.items.length} Wörter bleiben übrig.</p>
    <div class="gaptext">${text}</div>
    <div class="gapbank" id="bank">${c.opts.map((o, k) => `<button class="chip" data-o="${k}">${esc(gapWord(o))}</button>`).join('')}</div>
    <div id="fb"></div>
    <button class="btn primary actions" id="chk">Auswerten</button></div>`, `telc B1 · ${c.mod} · ${String(c.items.length * c.w).replace('.', ',')} Punkte`);
  const gaps = [...document.querySelectorAll('.tgap')], chips = [...document.querySelectorAll('#bank .chip')];
  const draw = () => {
    gaps.forEach((g, i) => {
      g.innerHTML = fill[i] === null ? `(${c.n0 + i})` : `<small>${c.n0 + i}</small> ${esc(gapWord(c.opts[fill[i]]))}`;
      g.classList.toggle('on', i === active); g.classList.toggle('full', fill[i] !== null);
    });
    chips.forEach((ch, k) => { ch.disabled = fill.includes(k); });
  };
  gaps.forEach((g, i) => g.onclick = () => { fill[i] = null; active = i; draw(); });
  chips.forEach((ch, k) => ch.onclick = () => {
    if (active < 0) return;
    fill[active] = k;
    const after = fill.findIndex((f, i) => f === null && i > active);
    active = after >= 0 ? after : fill.indexOf(null); // -1 when every gap is full
    draw();
  });
  draw();
  document.getElementById('chk').onclick = function () {
    let ok = 0;
    const rows = c.items.map((it, i) => {
      const right = fill[i] === it.a, ans = gapWord(c.opts[it.a]); if (right) ok++;
      const mine = fill[i] === null ? '–' : gapWord(c.opts[fill[i]]);
      gaps[i].disabled = true; gaps[i].classList.remove('on'); gaps[i].classList.add('full', right ? 'right' : 'wrong');
      gaps[i].innerHTML = `<small>${c.n0 + i}</small> ${right ? '' : `<s>${esc(mine)}</s> `}${esc(ans)}`;
      if (session.test && !right) session.missed.push(`${c.mod}, Nr. ${c.n0 + i} → ${ans}`);
      return `<li class="${right ? 'ok' : 'no'}"><b>${c.n0 + i} ${esc(ans)}</b> ${right ? '✓' : `<span class="muted">(du: ${esc(mine)})</span>`}${it.w ? `<br><span class="muted">${esc(it.w)}</span>` : ''}</li>`;
    }).join('');
    session.max += c.items.length * c.w; session.pts += ok * c.w;
    const best = (S.gaps ||= {})[c.id]; if (best === undefined || ok > best) S.gaps[c.id] = ok; save();
    const dec = x => String(x).replace('.', ',');
    document.getElementById('bank').remove();
    document.getElementById('fb').innerHTML = `<div class="feedback"><b>${ok} von ${c.items.length} richtig</b> · ${dec(ok * c.w)} von ${dec(c.items.length * c.w)} Punkten${ok / c.items.length >= 0.6 ? ' ✅' : ' (Ziel: 60 %)'}</div>
      <ul class="gapwhy small">${rows}</ul>
      <button class="btn primary actions" id="nx">Weiter</button>`;
    this.remove();
    document.getElementById('nx').onclick = () => next(ok / c.items.length >= 0.6);
  };
}

/* One text by id, or the least practised long text when no id is given. */
function startGapText(id) {
  const x = id && DATA.telc.parts.map((c, i) => ({ c, i })).find(p => p.c.id === id);
  if (x) markSeen('telc', x.i);
  startQueue('gaps', [x ? { t: 'telc', ...x } : telcPart('sb2')], {});
}

function gapsHome() {
  stopSpeech();
  const row = ({ c }) => {
    const b = (S.gaps || {})[c.id];
    return `<button class="tile" data-start="gaps:${c.id}" style="width:100%;min-height:0"><b>${esc(c.title)}</b><span>${c.items.length} Lücken, ${c.opts.length} Wörter${b === undefined ? ' · neu' : ` · bestes Ergebnis ${b}/${c.items.length}`}</span></button>`;
  };
  $app.innerHTML = `
    <div class="top"><button class="iconbtn" data-go="home" aria-label="Zurück">←</button><h1 style="flex:1">Lückentexte</h1></div>
    <p class="small muted" style="margin:10px 0 14px">Ein ganzer Text mit Lücken und <b>eine Wortliste für alle Lücken</b>, wie in Sprachbausteine Teil 2. In der Prüfung sind es 10 Lücken und 15 Wörter. Nach dem Auswerten siehst du zu jeder Lücke den Grund auf Englisch.</p>
    <button class="btn primary" data-start="gaps">▶ Nächster Text</button>
    <h2>Wie in der Prüfung</h2><div class="stack">${gapTexts('sb2').map(row).join('')}</div>
    <h2>Kurze Texte zum Aufwärmen</h2><div class="stack">${gapTexts('sb2m').map(row).join('')}</div>`;
}
