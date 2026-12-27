# Deutsch in 2 Minuten

A tiny, offline-first web app (PWA) for 2-minute German practice sessions, aimed at the telc Deutsch B1 exam (16.01.2027) → C1 and the *Leben in Deutschland* / Einbürgerungstest.

## What's inside
- **2-Minuten-Mix**: one tap gives a balanced round (flashcards, one decode card, one civics question, one exam-style task).
- **Wiederholen**: a round of the words you studied in the last two weeks (due ones first, then the ones you saw longest ago). Gut/Leicht here don't push the schedule ahead; Nochmal resets the word.
- **Probetests**: Einbürgerungstest (33 questions, pass at 17), B1 Lesen, Hören, Wortschatz & Grammatik (scored, pass at 60 %), plus Schreiben and Sprechen run-throughs. Results are saved and listed.
- **Wortschatz**: flashcards with example sentences and word-formation breakdowns, spaced repetition (Nochmal / Gut / Leicht). Nochmal brings the card back at the end of the same round; a new word answered Gut comes back once more about an hour later before moving on to 1, 3, 7 … days.
- **Wörterbuch** (`words.js`, `data/dictionary.json`): search about 30,000 words in German or English, offline. It covers your own decks, every built-in card (with example sentence, word formation and learning status) and a dictionary of common words with article, plural and verb forms. Conjugated forms (`ging`), plurals, ae/oe/ue/ss and small typos are found too.
- **Quizlet import**: paste a Quizlet export (tab between term and definition, one card per line). `Wort – Satz` on the front and `Bedeutung / Wortbildung` on the back are split automatically.
- **Entschlüsseln**: guess a word's meaning from its parts.
- **Leben in Deutschland**: 14 short lessons, each with its own numbered question set (417 official BAMF questions, general + your Bundesland; image questions left out for now). Rounds of 5 continue where you stopped, missed questions come back first, and the 2-Minuten-Mix picks up from the same spot.
- **telc B1** (exam page): the telc Deutsch B1 format (Leseverstehen 1–3, Sprachbausteine 1–2, Hörverstehen 1–3, one letter with 4 Leitpunkte, Mündlich 1–3; 60 % of 225 written and 60 % of 75 oral points) with practice in that format from `data/telc.json` (two full sets of original texts, 4 letters with model answers, speaking cards). Probetests: full written part, Lesen + Sprachbausteine, Hören, Brief, Sprechen. The older Goethe-format tasks (`mod: "Lesen 1"` etc. and `hb1`) stay in the data but are filtered out at boot while the telc exam is the goal.
- **Wortbank**: training for Sprachbausteine Teil 2. Single sentences on the small words that get mixed up (damit/daran, denn/weil/sobald, ob/dass/falls, bei/mit; `data/grammar.json` → `wortbank`), with the reason in English. They take turns with Meine Fehler in the daily mix.
- **Lückentexte** (`gaps.js`): whole texts with one word bank for all gaps, the Sprachbausteine Teil 2 format. 8 texts with 10 gaps and 15 words (`sb2` in `data/telc.json`) and 4 short ones with 5 gaps and 8 words (`sb2m`, also in the daily mix). Tap a gap, then a word; every gap has its reason in English.
- **da-Wörter**: damit, dafür, darauf, darüber, daran, davon, dazu … as single sentences (`data/grammar.json` → `daword`) and as a typed Mini-Schreiben set (`da`); the sentences share the daily mix slot with Wortbank.
- **Mini-Schreiben** (`writing.js`, `data/schreiben.json`): short typed writing drills, 5 sentences on one pattern per round (verb 2nd after Deshalb/Leider, verb last after weil/dass, um … zu vs damit, indirect questions, prepositions + case, capitals and spelling, formal Sie, fixed letter lines, yes/no questions, fixed prepositions, verbs with Dativ, plurals, arriving vs staying). Answers are whole sentences checked strictly for capitals and spelling, with "Fast!" feedback and a word-by-word comparison. Missed sentences come back at the end of the round and more often later, and one sentence goes into every 2-Minuten-Mix. The first mix of the day asks the line marked `daily` (Bitte geben Sie mir Bescheid.). After that, the sets marked `focus` (Der formelle Rahmen: the fixed lines of a formal letter; Es fällt mir schwer, … zu …) supply it in every second mix, and an item's `f` makes it come up more often.
- **Typing without German keys**: every typed answer accepts ae, oe, ue and ss for ä, ö, ü and ß (`toUmlauts` in `app.js`). Leaving the umlaut out ("schon" for "schön") is still a mistake.
- **Lesen, Hören (dictation), Schreiben, Sprechen** micro-tasks; the daily mix includes one short telc part.
- **Levels**: every built-in word, decode card, grammar topic and workbook unit has a CEFR level (`lv`). Words in the official Goethe A1/A2/B1 word lists also have `gl: 1`; the rest were estimated. By default (Einstellungen → Fokus: B1-Prüfung) new words up to B1 come first; B2/C1 words stay in the app and are marked as beyond B1.
- **B1-Wortliste** deck (`data/base/b1_wortliste.json`): about 1,390 headwords from the Goethe-Zertifikat B1 word list that the curated decks don't cover, with English meanings and example sentences written for this app.

## Practice exams and cheat sheet
- [telc B1 Probeprüfung](https://braundub.github.io/deutsch-2min/probe/telc-b1.html): Kurztest, full written part (/225), oral (/75) and letter practice with a 30-minute timer.
- [telc B1 Probeprüfung 2 · Lesen und Schreiben](https://braundub.github.io/deutsch-2min/probe/telc-b1-2.html): all-new reading, Sprachbausteine and letters.
- [telc B1 Probeprüfung 3 · 30 Minuten](https://braundub.github.io/deutsch-2min/probe/telc-b1-3.html): a 30-minute practice round.
- [telc B1 Probeprüfung 4 · Zwei Briefe](https://braundub.github.io/deutsch-2min/probe/telc-b1-4.html): Lesen Teil 1, Sprachbausteine 2 and two letters.
- [Meine Fehler – Spickzettel](docs/spickzettel.md): my recurring letter mistakes with corrections.

Writing feedback buttons ("Mit Gemini prüfen" / "Mit Gemini bewerten") copy a grading prompt and open Gemini; paste it there.

Progress lives in the browser's localStorage on your device. Use Settings → Export to back it up.

## Install on your phone
Open the GitHub Pages URL in Safari (iPhone) or Chrome (Android) → Share → **Add to Home Screen**.

## Develop
No build step. Serve the folder (`python3 -m http.server`) and open `http://localhost:8000`.
Content lives in `data/*.json`. The study-plan content pack goes in `data/content/`; run `python3 merge_content.py .` to merge it with `data/base/` into the files the app loads. After changing files, bump `CACHE` in `sw.js` so phones pick up the update.

Dictionary: the [Ding](https://dict.tu-chemnitz.de/) dictionary by Frank Richter, TU Chemnitz (GPL-2.0-or-later, see `data/dictionary-LICENSE.txt`), shortened to common words. Rebuild it with `tools/build_dictionary.py` (the source and steps are at the top of that file).

Civics questions: BAMF Gesamtfragenkatalog, via the MIT-licensed [leben-in-deutschland-scrapper](https://github.com/leben-in-deutschland/leben-in-deutschland-scrapper) dataset.
