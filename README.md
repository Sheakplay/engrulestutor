# English Grammar Academy

An interactive, dark-themed English grammar trainer inspired by the focused split-screen workflow of HTML Academy. Built with **zero external dependencies** (pure HTML5, CSS3, and vanilla ES6+ JavaScript) so it deploys directly to **GitHub Pages** with no build step.

## Features

- **Split-Screen Trainer Workspace** — Live-rendered Markdown theory sheet (`rules/*.md`) on the left with clickable audio examples, a draggable resize splitter, and collapsible vertical **Theory** rail, paired with interactive practice and a topbar `Tasks (completed X of Y)` dropdown checklist.
- **34 Structured Lessons across 8 Modules (408 Exercises)** — incl. new modules *Speech, Habits & Wishes* (phrasal verbs, reported speech, used to/would, wish, question tags) and *Quantity, Degree & Linking* (countable/uncountable, so/such/too/enough, make/do & say/tell, linking words).
- **Former 25-lesson core** — Covers Present Tenses, Past Tenses, Future Tenses, Tricky Tense Contrasts, Essential Grammar (Articles, Modals, Conditionals, Passive Voice), and Everyday Patterns & Modifiers (Prepositions of Time `by`/`until`, Relative Clauses, Comparatives & Superlatives, Reflexive & Emphatic Pronouns, Gerunds & Infinitives incl. `without + -ing`, `have/has` Expressions & `no` vs `not any`, and `who else / what else` & Indirect Questions).
- **11 Interactive Exercise Types** (new: `match-pairs`, `categorize`, `translate` RU→EN, `timeline-pick` with mini timelines, `speak` with speech recognition) — original six:
  1. `fill-blank` — Inline auto-sizing blank inputs
  2. `multiple-choice` — Live sentence-slot preview + keyboard shortcuts (`1`–`4`)
  3. `word-builder` — Scrambled clickable word tiles with Backspace undo & letter-typing tile selection
  4. `fix-mistake` — Clickable suspect-word highlighter + visual red/green diff feedback
  5. `transform` — Source sentence with audio playback + rewrite prompt
  6. `context-cloze` — Multi-blank passage with per-blank validation
- **Smart Validation, Word-Level Diff & Typo Nudge** — Case-insensitive, punctuation-tolerant, handles curly apostrophes, treats standard English contractions symmetrically (`doesn't` = `does not`, `I've` = `I have`, `won't` = `will not`, `can't` = `cannot`, etc.), nudges on near-typos without breaking your streak, and renders inline red/green word diffs on errors.
- **Customizable Mixed Exam Builder** — Pick modules (with `Select All` / `Tenses Only` presets), CEFR level (`All`, `A2–B1`, `B1–B2`, `B2`), question count (`10`, `15`, `25`), **Strict Mode** (hides hints & explanations until the final Exam Report), and an optional live **Countdown Timer**, plus saved recent/best exam history.
- **Spaced-Repetition (SRS) Mistakes Review & Weakest Topics Radar** — Incorrect answers enter a 4-box SRS schedule (`Immediate` → `+1d` → `+3d` → `+7d` → `Mastered`), with **Due Today** vs **All Mistakes** filtering, Weakest Topics rankings, and a one-click **Drill Weakest 10** mode.
- **Dictation / Listening Mode & `0.75×` Slow Speed** — Train your ear by typing 10 spoken sentences (drawn from All Topics or the Current Lesson) with normal (`1×`) and slow (`0.75×`) Web Speech API playback (`US` / `UK` accent toggle), inline diffs, clickable Theory example audio, and an optional **Auto-read** toggle on correct answers.
- **Global Command Palette (`Ctrl+K` / `Cmd+K`)** — Dark IDE-style fuzzy search across all 25 lessons, live Markdown theory headings, all 122 irregular verbs, and quick actions.
- **Daily Practice Goal, 12-Week Activity Heatmap & JSON Backup** — Click the topbar progress pill to inspect your daily goal progress, daily streak, 84-day activity heatmap, weakest topics radar, and export/import a single `.json` backup of all progress and settings.
- **Irregular Verbs Reference & Practice Trainer** — Searchable reference table of 122 essential irregular verbs (`V1` / `V2` / `V3`) filterable by pattern (`AAA`, `ABB`, `ABC`, `ABA`) plus 3 standalone drill modes (`Type V2 & V3`, `In Context`, `Quick Quiz`) with `Top 55` / `All 122` / `To Learn` pools.
- **Deep-Links & Extended Keyboard Mastery** — Click **See Rule in Theory** inside wrong/revealed feedback to jump directly to the lesson's Common Mistakes / rules section with an amber highlight pulse. Use `Enter` (check / next), `1`–`4` (MC), `Backspace` & letter typing (Word Builder), `H` (Hint), `L` (Listen), `T` (Toggle Theory), `Alt+←`/`Alt+→` (prev/next task), `Ctrl+K`/`⌘K` (Command Palette), and `Esc` (close overlays).

- **4 Screens** — `#dashboard` «Моё обучение», `#courses` catalog, `#course/<id>` lesson timeline, `#trainer/...` workspace, plus `#cheatsheet` (printable one-page summary).
- **Lesson Review SRS** — a fully completed lesson comes back for a 6-task review after 3 → 7 → 14 → 30 days (pass ≥ 80%).
- **Placement Test** — 24 questions A2–B2 recommend where to start.
- **RU→EN Translation Mode** and **🇷🇺 «Ловушка» notes** on Russian-speaker traps in hints and feedback.
- **Android-friendly** — installable PWA with full offline cache, haptic feedback (toggle «Вибрация»), one-row mobile action bar, missing-apostrophe tolerance (`doesnt` → accepted with a nudge).

## Install on Android (PWA)

Open the GitHub Pages URL in Chrome on Android → menu **⋮ → Install app / Add to Home screen**. After the first visit all lessons work offline. To publish in Google Play later, wrap the same URL as a Trusted Web Activity (Bubblewrap / PWABuilder).

## Project Structure

```text
.
├── index.html
├── .nojekyll
├── css/
│   ├── styles.css
│   └── widgets.css          # New exercise widgets, review/danger-zone styles
├── js/
│   ├── markdown.js          # XSS-safe zero-dependency Markdown renderer with headings & audio buttons
│   ├── speech.js            # Web Speech API (US/UK, 1×/0.75×) pronunciation wrapper
│   ├── irregular-verbs.js   # 122 irregular verbs reference & standalone practice trainer
│   ├── exercises.js         # 6 exercise widgets, smart answer validator, typo detection & inline diff
│   ├── features.js          # SRS Mistakes, Weakest Topics, Heatmap/Backup modal, Exam Builder, Command Palette
│   ├── views.js             # Dashboard / Courses / Course / Cheatsheet screens
│   └── app.js               # Hash router, workspace controller, all session modes, shortcuts
├── data/
│   ├── curriculum.json      # Course structure (8 modules, 34 lessons) + extras
│   ├── exercises/           # JSON exercise banks per module (408 exercises)
│   ├── diagnostic.json      # Placement test
│   └── translation-ru-en.json
├── rules/                   # Markdown grammar guides (01..34) + cheatsheet.md
│   └── ru/                  # Russian versions
├── manifest.webmanifest, sw.js, icons/   # PWA
```

## Local Preview

Because the app fetches `./data/*.json` and `./rules/*.md` dynamically, serve the directory with any static HTTP server (browsers restrict `fetch()` over `file://`):

```bash
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000) in your browser.

## Deploy to GitHub Pages

1. **Create a GitHub repository** (e.g., `english-grammar-academy`) and push this project to the `main` branch:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: English Grammar Academy"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
2. On GitHub, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **Deploy from a branch**.
4. Choose branch **`main`** and folder **`/ (root)`**, then click **Save**.
5. Wait ~1 minute and visit `https://<your-username>.github.io/<your-repo>/`.

All asset paths use relative URLs (`./css/...`, `./js/...`, `./data/...`, `./rules/...`) and `.nojekyll` is included so the site works seamlessly on any GitHub Pages subpath.
