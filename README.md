# English Grammar Academy

An interactive, dark-themed English grammar trainer inspired by the focused split-screen workflow of HTML Academy. Built with **zero external dependencies** (pure HTML5, CSS3, and vanilla ES6+ JavaScript) so it deploys directly to **GitHub Pages** with no build step.

## Features

- **Split-Screen Trainer Workspace** — Live-rendered Markdown theory sheet (`rules/*.md`) on the left with a draggable resize splitter and collapsible vertical **Theory** rail, paired with interactive practice and a collapsible `Tasks (completed X of Y)` checklist drawer on the right.
- **23 Structured Lessons across 6 Modules (276 Exercises)** — Covers Present Tenses, Past Tenses, Future Tenses, Tricky Tense Contrasts, Essential Grammar (Articles, Modals, Conditionals, Passive Voice), and Everyday Patterns & Modifiers (Prepositions of Time `by`/`until`, Relative Clauses, Comparatives & Superlatives, Reflexive & Emphatic Pronouns, Gerunds & Infinitives incl. `without + -ing`).
- **6 Interactive Exercise Types**:
  1. `fill-blank` — Inline auto-sizing blank inputs
  2. `multiple-choice` — Live sentence-slot preview + keyboard shortcuts (`1`–`4`)
  3. `word-builder` — Scrambled clickable word tiles with Backspace undo
  4. `fix-mistake` — Clickable suspect-word highlighter + visual red/green diff feedback
  5. `transform` — Source sentence with audio playback + rewrite prompt
  6. `context-cloze` — Multi-blank passage with per-blank validation
- **Smart Answer Validation** — Case-insensitive, punctuation-tolerant, handles curly apostrophes, and treats standard English contractions symmetrically (`doesn't` = `does not`, `I've` = `I have`, `won't` = `will not`, `can't` = `cannot`, etc.).
- **Mixed Exam Mode** — 15 randomized questions drawn across all modules with topic names and theory hidden until answered, plus a detailed per-topic score report.
- **Mistakes Review Queue** — Incorrect answers are automatically queued; solving an exercise cleanly removes it from your Mistakes queue.
- **Irregular Verbs Modal** — Searchable reference table of 122 essential irregular verbs (`V1` / `V2` / `V3`) filterable by pattern (`AAA`, `ABB`, `ABC`, `ABA`) with click-to-pronounce Web Speech API audio (`US` / `UK` accent toggle).
- **Persistent Progress** — Saved automatically to `localStorage` (completed tasks, active streak, mistakes queue, last opened lesson, and panel layout preferences).

## Project Structure

```text
.
├── index.html
├── .nojekyll
├── css/
│   └── styles.css
├── js/
│   ├── markdown.js          # XSS-safe zero-dependency Markdown renderer
│   ├── speech.js            # Web Speech API (US/UK) pronunciation wrapper
│   ├── irregular-verbs.js   # 122 irregular verbs modal + search/filter
│   ├── exercises.js         # 6 exercise widgets + smart answer validator
│   └── app.js               # Workspace controller, exam/mistakes modes, localStorage
├── data/
│   ├── curriculum.json      # Course structure (6 modules, 23 lessons)
│   └── exercises/           # JSON exercise banks per module (276 exercises)
└── rules/                   # Live Markdown grammar guides (01..23)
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
