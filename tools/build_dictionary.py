"""Build data/dictionary.json, the offline German-English dictionary behind the Wörterbuch page.

Source: the Ding dictionary by Frank Richter (TU Chemnitz), GPL-2.0-or-later, as packaged in
Debian/Ubuntu ("trans-de-en", file usr/share/trans/de-en). Only common words are kept, ranked with
the wordfreq package (pip install wordfreq).

    python3 tools/build_dictionary.py path/to/de-en

Each output row is [word, kind, plural, forms, senses, frequency]:
    word       "Haus", "gehen", "sich freuen"
    kind       "der" / "die" / "das" / "der/die" / "pl" for nouns, else "v", "adj", "adv", ... or ""
    plural     "Häuser" (nouns only)
    forms      "geht, ging, gegangen" (irregular and regular verb forms, comparatives)
    senses     "house; home | ..." (senses split by " | ", synonyms by "; ")
    frequency  Zipf frequency of the German word (about 1.0 rare to 7.5 very common)
"""
import collections, json, os, re, sys
from wordfreq import zipf_frequency

MIN_ZIPF = 2.7      # keep words at least this common
MAX_SENSES = 7
MAX_GLOSSES = 3
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'dictionary.json')

ARTICLES = {'m': 'der', 'f': 'die', 'n': 'das', 'm,f': 'der/die', 'f,m': 'der/die', 'm,n': 'der/das',
            'n,m': 'der/das', 'f,n': 'die/das', 'n,f': 'die/das', 'pl': 'pl'}
KINDS = {'v': 'v', 'vt': 'v', 'vi': 'v', 'vr': 'v', 'adj': 'adj', 'adv': 'adv', 'prp': 'prep', 'conj': 'conj',
         'pron': 'pron', 'ppron': 'pron', 'num': 'num', 'interj': 'interj', 'art': 'art'}
GENDERS = ('der', 'die', 'das', 'der/die', 'der/das', 'die/das')
# Main senses that the ranking gets wrong or the source spreads over phrases: always shown first.
LEAD = {
    'Frau': 'woman', 'Haus': 'house', 'Mensch': 'human being; person', 'Bürger': 'citizen', 'Teil': 'part', 'Bild': 'picture',
    'Ziel': 'goal; target; destination', 'Rolle': 'role; roll', 'Freundin': '(female) friend; girlfriend',
    'Freund': '(male) friend; boyfriend', 'Film': 'film; movie', 'Folge': 'consequence; episode', 'Daten': 'data',
    'Fall': 'case; fall', 'Angst': 'fear', 'Opfer': 'victim; sacrifice', 'Möglichkeit': 'possibility; opportunity',
    'Höhe': 'height; level', 'Programm': 'programme; program', 'Punkt': 'point; dot; full stop', 'Verein': 'club; association',
    'Bahn': 'train; railway', 'Stand': 'stand; state (of things); level', 'Unternehmen': 'company', 'Licht': 'light',
    'Straße': 'street; road', 'Platz': 'place; seat; square; space', 'Kreis': 'circle; district', 'Rahmen': 'frame; framework',
    'machen': 'to make; to do', 'brauchen': 'to need', 'arbeiten': 'to work', 'lassen': 'to let; to leave', 'treffen': 'to meet; to hit',
    'erhalten': 'to receive; to preserve', 'stellen': 'to put; to place (upright)', 'setzen': 'to set; to put', 'sich setzen': 'to sit down',
    'schaffen': 'to manage (to do); to create', 'dürfen': 'to be allowed to; may', 'hören': 'to hear; to listen', 'glauben': 'to believe; to think',
    'geben': 'to give', 'tun': 'to do', 'sagen': 'to say; to tell', 'anrufen': 'to call; to phone', 'fahren': 'to drive; to go (by vehicle)',
    'bringen': 'to bring; to take', 'führen': 'to lead; to guide', 'suchen': 'to look for; to search', 'werden': 'to become; will (future)',
    'laufen': 'to walk; to run', 'liegen': 'to lie (be located)', 'sich treffen': 'to meet', 'sich verstehen': 'to get along',
    'umziehen': 'to move (house)', 'groß': 'big; large; tall', 'schlecht': 'bad', 'schön': 'beautiful; nice', 'wenig': 'little; few',
    'übernehmen': 'to take over', 'entwickeln': 'to develop', 'unterstützen': 'to support', 'nutzen': 'to use', 'verwenden': 'to use',
    'benutzen': 'to use', 'bilden': 'to form; to educate', 'verhindern': 'to prevent', 'verkaufen': 'to sell', 'nennen': 'to name; to call',
    'bestehen': 'to pass (an exam); to exist; to insist', 'schließen': 'to close; to conclude', 'erscheinen': 'to appear; to seem',
    'liefern': 'to deliver', 'melden': 'to report', 'sich melden': 'to get in touch', 'sich leisten': 'to afford',
    'passieren': 'to happen', 'aufnehmen': 'to record; to take in', 'treten': 'to step; to kick', 'enthalten': 'to contain',
    'zählen': 'to count', 'gestalten': 'to design; to shape', 'fordern': 'to demand', 'rechnen': 'to calculate; to reckon',
    'gucken': 'to look', 'heißen': 'to be called; to mean', 'verlängern': 'to extend; to renew', 'kostenlos': 'free (of charge)',
    'lustig': 'funny', 'persönlich': 'personal', 'tief': 'deep; low', 'verletzt': 'injured', 'gespannt': 'curious; excited; tense',
    'ausgezeichnet': 'excellent', 'aktuell': 'current', 'angeblich': 'alleged', 'gesund': 'healthy', 'komplett': 'complete',
    'plötzlich': 'sudden', 'locker': 'loose; relaxed', 'Küche': 'kitchen; cuisine', 'Geschenk': 'present; gift',
    'glücklich': 'happy; lucky', 'vorstellen': 'to introduce; to imagine', 'sich vorstellen': 'to imagine; to introduce yourself',
}
TWO_GENDERS = set('''Band See Leiter Steuer Moment Gehalt Golf Heft Erbe Schild Tor Mark Bund Laster Kunde Weise Kiefer Tau Verdienst
    Messer Junge Model Stift Bulle Elf Alt Flur Marsch Gute Otter Ex Blonde Verrückte Koppel Bauer Hut Ober Dicke Heide Maß Taube Harz
    Militär Single Partikel Virus Kleine Vorsitzende Obdachlose Angestellte Auserwählte
    Ekel Rasen Plastik Mandarin Pils Wecken'''.split())
WRONG = {('Schnitzel', 'der'), ('Pedal', 'der')}
# Same for little words, by word class.
LEAD_KIND = {
    ('immer', 'adv'): 'always', ('allein', 'adv'): 'alone', ('noch', 'adv'): 'still; yet', ('ganz', 'adv'): 'quite; completely',
    ('früher', 'adv'): 'earlier; in the past; used to', ('zunächst', 'adv'): 'at first; initially', ('gleich', 'adv'): 'right away; equally',
    ('gleich', 'adj'): 'same', ('wohl', 'adv'): 'probably; well', ('wegen', 'prep'): 'because of', ('trotz', 'prep'): 'despite; in spite of',
    ('während', 'conj'): 'while; whereas', ('leider', 'adv'): 'unfortunately', ('besser', 'adv'): 'better',
    ('Junge', 'der'): 'boy', ('Leiter', 'der'): 'head; manager; leader', ('Leiter', 'die'): 'ladder',
}
SKIP = re.compile(r'\[(vulg|slang|obs|archaic|veraltet|altertümlich|pej|Schw|Ös|Berlin|Bayr|ornith|geogr|chem|min|hist|becoming dated|selten|obsolete)\b[^\]]*\]')
FIELD = re.compile(r'\[(techn|electr|constr|geol|mus|naut|mil|mach|auto|comp|print|telco|phys|math|textil|agr|biol|zool|bot|anat|med|jur|sport|aviat|art|ling|mining|photo)\.?\]')  # specialist senses rank lower
PRONOUN = re.compile(r'^(ich/er/sie/es|ich/er/sie|er/sie/es|er/sie|ich|du|wir/sie|wir|ihr|sie|es|am)\s+')
AUX = re.compile(r'^(ist/war|hat/hatte|ist|hat|war|hatte)\s+')
WORD = re.compile(r"^[A-Za-zÄÖÜäöüß]+(-[A-Za-zÄÖÜäöüß]+)*$")


def split_top(text, sep=';'):
    """Split on sep, but not inside (), [] or {}."""
    out, depth, cur = [], 0, ''
    for ch in text:
        if ch in '([{':
            depth += 1
        elif ch in ')]}':
            depth = max(0, depth - 1)
        if ch == sep and depth == 0:
            out.append(cur.strip())
            cur = ''
        else:
            cur += ch
    out.append(cur.strip())
    return out


def clean(text):
    text = re.sub(r'\{[^}]*\}|\[[^\]]*\]|<[^>]*>|~\S+', ' ', text)
    text = re.sub(r'(?<!\S)/[^/ ]+/(?!\S)', ' ', text)  # /abbr./
    return re.sub(r'\s+', ' ', text.replace('’', "'")).strip(' ,;')


def tag_of(text):
    for t in re.findall(r'\{([^}]*)\}', text):
        t = t.split(';')[0].strip()
        if t in ARTICLES or t in KINDS:
            return t
    return ''


def headword(text):
    """'etw. kaufen {vt} [ugs.]' -> 'kaufen'; None if it is a phrase."""
    w = re.sub(r'\([^)]*\)', ' ', clean(text))
    w = re.sub(r'\s+', ' ', w).strip()
    w = re.sub(r'^((etw\.|jdn\.|jdm\.|jds\.)(/(etw\.|jdn\.|jdm\.))?\s+)+', '', w)
    w = re.sub(r'^sich (etw\.|jdn\.|jdm\.)(/\S+)?\s+', 'sich ', w)
    w = re.sub(r'\s+(etw\.|jdn\.|jdm\.)(/\S+)?$', '', w)
    bare = w[5:] if w.startswith('sich ') else w
    if '-' in w and not re.match(r'^[EUST]-[A-Z][a-zäöüß]+$', w):  # frequencies of hyphenated words are unreliable
        return None
    return w if WORD.match(bare) and len(bare) > 1 else None


def glosses(segment):
    out = []
    for g in split_top(segment):
        if SKIP.search(g):
            continue
        g = clean(g)
        if g and len(g) <= 60 and g not in out:
            out.append(g)
    return out


def verb_forms(de_segments, word):
    """Conjugated forms listed after a verb: 'er/sie geht', 'ich/er/sie ging', 'gegangen'."""
    out = []
    bare = word[5:] if word.startswith('sich ') else word
    for n, seg in enumerate(de_segments[1:24]):
        f = re.sub(r'\([^)]*\)', ' ', clean(seg)).strip()
        had_pronoun = bool(PRONOUN.match(f))
        f = AUX.sub('', PRONOUN.sub('', f))
        f = re.sub(r'\b(sich|mich|dich|uns|euch)(/sich)?\b', ' ', f).strip()
        f = re.sub(r'\s+', ' ', f)
        parts = f.split(' ')
        separable = len(parts) == 2 and bare != parts[1] and bare.startswith(parts[1])
        if (len(parts) > 1 and not separable) or 'nicht' in parts or not all(WORD.match(p) for p in parts):
            continue
        if n > 2 and not had_pronoun and not separable:
            continue
        if f.endswith('nd') and not had_pronoun or f == bare or f[:1].isupper():
            continue
        if f not in out:
            out.append(f)
    return out


def main(path):
    entries = {}
    for line in open(path, encoding='utf-8'):
        if line.startswith('#') or ' :: ' not in line:
            continue
        de, en = line.rstrip('\n').split(' :: ', 1)
        de_segs, en_segs = [s.strip() for s in de.split(' | ')], [s.strip() for s in en.split(' | ')]
        gl = glosses(en_segs[0])
        if not gl:
            continue
        heads = split_top(de_segs[0])
        line_tag = tag_of(de_segs[0][::1].split(';')[-1]) or tag_of(en_segs[0])
        plurals = split_top(de_segs[1]) if len(de_segs) > 1 and '{pl}' in de_segs[1] else []
        for i, h in enumerate(heads):
            if SKIP.search(h):
                continue
            w = headword(h)
            if not w:
                continue
            tag = tag_of(h) or (line_tag if line_tag in KINDS else '')
            if tag in ARTICLES and not w[0].isupper():
                continue
            kind = ARTICLES.get(tag) or KINDS.get(tag, '')
            bare = w[5:] if w.startswith('sich ') else w
            zipf = zipf_frequency(bare, 'de')
            if zipf < MIN_ZIPF or (w, kind) in WRONG:
                continue
            e = entries.setdefault((w, kind), {'zipf': zipf, 'plural': collections.Counter(), 'forms': [], 'senses': [], 'leads': 0})
            e['leads'] += i == 0
            if kind in GENDERS and (len(plurals) == len(heads) or (i == 0 and plurals)):
                p = headword(plurals[i])
                if p:
                    e['plural'][p] += 1
            if kind == 'v' and len(heads) == 1:
                for f in verb_forms(de_segs, w):
                    if f not in e['forms']:
                        e['forms'].append(f)
            if kind == 'adj' and len(heads) == 1:
                for seg in de_segs[1:3]:
                    f = re.sub(r'^am ', '', clean(seg))
                    if WORD.match(f) and f.endswith(('er', 'sten')) and f[0].islower() and f not in e['forms']:
                        e['forms'].append(f)
            # Main senses come first: the word leads its line, the line has many sub-entries, the English is common.
            first = re.sub(r'\([^)]*\)', '', gl[0]).strip()
            first = re.sub(r'^to ', '', first)
            score = (1.8 if i == 0 else 0) + min(len(de_segs), 16) / 5 + zipf_frequency(first, 'en') * 0.6
            if '(' in h or '(' in en_segs[0]:
                score -= 0.7
            if FIELD.search(de_segs[0]) or FIELD.search(en_segs[0]):
                score -= 1.5
            rare = min(zipf_frequency(t, 'en') for t in re.findall(r"[A-Za-z']+", first) or ['x']) < 2.6
            if len(first.split()) > 2:
                score -= 1.5
            e['senses'].append((score - (4 if rare else 0), gl, rare))

    # The source has slips such as "Erfolg {f}". A wrong gender is worse than a missing rare sense, so a noun
    # keeps its best-attested gender only, unless it is a known word with two genders.
    nouns = collections.defaultdict(list)
    for (w, kind), e in entries.items():
        if kind in ('der', 'die', 'das'):
            nouns[w].append((kind, e))
    for w, found in nouns.items():
        if len(found) > 1 and w not in TWO_GENDERS:
            found.sort(key=lambda f: (-(f[1]['leads'] + 2 * bool(f[1]['plural'])), -len(f[1]['senses'])))
            for kind, _ in found[1:]:
                del entries[(w, kind)]
                if '-v' in sys.argv:
                    print('kept', found[0][0], 'dropped', kind, w)
            del found[1:]
    others = {w for (w, kind) in entries if w[0].islower()}

    rows = []
    for (w, kind), e in entries.items():
        senses, seen = [], set()
        lead = LEAD_KIND.get((w, kind))
        if not lead and w in LEAD and (kind in ('v', 'adj') or kind in GENDERS):
            lead = LEAD[w]
        if lead:
            senses.append(lead)
            seen.update(re.split('; ', lead.lower()))
            seen.update(g + ' sth.' for g in list(seen))
        for _, gl, rare in sorted(e['senses'], key=lambda s: -s[0]):
            fresh = [g for g in gl if g.lower() not in seen][:MAX_GLOSSES]
            if not fresh or (rare and senses):  # rare English only when there is nothing better
                continue
            seen.update(g.lower() for g in fresh)
            senses.append('; '.join(fresh))
            if len(senses) == MAX_SENSES:
                break
        plural = e['plural'].most_common(1)[0][0] if e['plural'] else ''
        # The frequency list ignores capitals, so "Aber" (noun) would look as common as "aber".
        if w[0].isupper() and w.lower() in others:
            e['zipf'] -= 1.5
        rows.append([w, kind, plural, ', '.join(e['forms'][:12]), ' | '.join(senses), round(e['zipf'], 1)])
    # An untagged duplicate adds nothing when the same word exists with its word class.
    tagged = {r[0] for r in rows if r[1]}
    rows = [r for r in rows if r[1] or r[0] not in tagged]
    rows.sort(key=lambda r: (-r[5], r[0], r[1]))
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in rows) + '\n]\n')
    print(len(rows), 'entries,', os.path.getsize(OUT) // 1024, 'KB')


if __name__ == '__main__':
    main(sys.argv[1])
