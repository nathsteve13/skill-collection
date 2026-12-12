# context-anatomy: guide

context-anatomy turns one part of a real system into a page you can play. Your agents, scripts and data stores become parts of a small machine. One real case (a run, a record or an event) travels through the machine step by step, and every number on the page is read from your own files.

```
/context-anatomy
"make a visualization of my backtest pipeline so I can understand it"
"I don't understand my ingest pipeline anymore, make it something I can play with"
"show me step by step how a failed prediction makes the learner run"
"add the review agent to the pipeline visualization"
```

## Contents

- [What you get](#what-you-get)
- [What it needs](#what-it-needs)
- [Install](#install)
- [How a build works](#how-a-build-works)
- [Workflows](#workflows)
- [Why scripts, and what that means for different models](#why-scripts-and-what-that-means-for-different-models)
- [The scripts](#the-scripts)
- [The build folder](#the-build-folder)
- [build.json: stages, status and flags](#buildjson-stages-status-and-flags)
- [The checks](#the-checks)
- [Troubleshooting](#troubleshooting)
- [Versions](#versions)
- [Credits](#credits)

## What you get

One standalone `index.html` file. Open it in any browser.

| On the page | What it does |
|---|---|
| **The machine** | An isometric drawing. Each part is a real part of your system. An agent is a person at a desk. A script is a machine. A database or a folder of runs is a cabinet or a set of drums. The orchestrator is a console with lights. |
| **The workpiece** | One card that travels from part to part. Its label says what it has become at each step, for example "a new run", then "3 prices", then "marked prices". |
| **Story bar** | One timeline for the whole page. Play, pause, and drag (scrub) it. Each tick is one step. Play stops by itself at the next step and opens that step's sidebar. "Play through" runs without stopping. There are also Prev and Next buttons and three speeds. |
| **Sidebar** | Opens for every step, with five sections: *What happens*, a mini picture, *The technical part*, *In this case* (the real values) and *Why it matters*. It ends with *Where to check*, which points at `file:line` in your code. |
| **Mini picture** | A small picture you can press, one for every step. The kinds are: a row of sub-steps, a real record, modes you switch, a slider around a real threshold, a flow, bars and check lamps. |
| **Break-down views** | Double-click a part to take it apart. Drag the pieces around, and tap a piece to read about it. |
| **Zoom** | Mouse wheel, trackpad pinch, two-finger pinch on a phone, drag to move, the + − Fit buttons, or the keys `+` `-` `0`. |
| **Keyboard** | Space plays and pauses. The left and right arrows go to the previous and next step. |
| **Links to a step** | `index.html#story=5` opens step 5. `#breakdown=<id>` opens a break-down view. |
| **Reduced motion** | If your system asks for less motion, Play jumps from step to step without animation. |

The page works at laptop size (1366×768), desktop size (1920×1080) and phone size (390×844). These are checked on every build.

## What it needs

| Need | Why |
|---|---|
| **Node.js 18 or newer** | All the scripts are Node scripts. They use only Node's built-in modules, so there is no `npm install`. |
| **Chrome or Chromium** | Only for the last check (`check_features.mjs`), which opens the page in a hidden browser. Set `CHROME_PATH` if the browser is not found by itself. With no browser, you still get the page, but it is marked unverified. |
| **Internet, when you open the page** | The page loads one library, GSAP 3.12.5, from cdnjs at one fixed version. Everything else is inside the HTML file. |
| **Read access to your system's folder** | The skill only reads files. It never connects to a database, a service or an API. It names your data stores from config and compose files. |

It works with any agent that can run Node and read files: Claude Code, Codex, Cursor, Gemini CLI and others.

**Check your Node version first:** run `node --version`. The `npx skills` installer needs Node 22 or newer, and the skill's scripts need Node 18 or newer. On old Node (14 or older) the installer crashes with `SyntaxError: Unexpected token '??='`, which doesn't say what is wrong. If you use conda, an old Node often comes from the active environment: check `which node`.

## Install

See [Install in the README](../README.md#install). To install only this skill:

```bash
npx skills add nathsteve13/skill-collection --skill context-anatomy
```

Or, in Claude Code:

```
/plugin marketplace add nathsteve13/skill-collection
/plugin install context-anatomy@nathsteve13-skills
```

## How a build works

A build moves through eight stages. The agent finishes one stage, then a script checks it before the next stage can start. If a stage is not finished, the script refuses and prints what is missing.

```mermaid
flowchart TD
    A[started<br/>build folder made] --> B[context<br/>script reads your files]
    B -->|which case to follow?| Q1{{you pick a case}}
    Q1 --> C[plan<br/>picture idea, parts, steps, facts]
    C -->|you approve the plan| D[approved]
    C -->|you ask for changes| C
    D --> E[skeleton<br/>every part drawn]
    E --> F[steps<br/>every step with sidebar and mini picture]
    F --> G[polish<br/>motion, break-down views, zoom]
    G --> H[verified<br/>feature check and number check pass]
```

You answer in two places:

1. **Which case to follow.** If you did not name one, it lists up to 5 real ones it found in your files, for example 5 failed predictions, and asks you to pick.
2. **The plan.** It shows the plan with every step's `file:line`, every part's real name (the script, the agent with its model, the store) and what the page will give you. **Nothing is drawn before you say yes.** You can ask for changes up to 3 times.

After your yes, it builds to the end without asking again.

| Stage | What happens | Done when |
|---|---|---|
| started | The build folder and `build.json` are made. | the folder exists |
| context | `gather_context.mjs` reads your system and writes `context.json` and `coverage.md`. | the script exits 0 |
| plan | The agent proposes 2–3 picture ideas, or works with yours, and writes `plan.md`. Every number and pointer is saved with `facts.mjs`, which re-reads the source file. | `plan.md` has all its parts and every fact is in `facts.json` |
| approved | Your explicit yes is recorded, with your words. | your yes is in `build.json` |
| skeleton | Every planned part is drawn. | `index.html` builds |
| steps | Every step gets its sidebar, mini picture and `file:line` pointers. Numbers are written only as fact placeholders like `{{F12}}`. | `story.json` passes its format check |
| polish | Motion, break-down views and zoom are added. | the page rebuilds |
| verified | Both checks run. | `check_numbers.mjs` and `check_features.mjs` both exit 0 |

## Workflows

### 1. The normal build: follow one real case

Say what you want explained, and name a case if you have one:

```
"make a visualization of my test pipeline so I can understand it.
 Follow the failed run run-20261126-01."
```

Then you pick the case (if you didn't name one), approve the plan, and get the page. A full build of a real multi-agent system took about 25 minutes in testing.

### 2. No real case in your files: a code-path build

If your system has no runs, records or events in its folder yet, the skill offers a **code-path build**:
- The page follows the code instead of real data.
- Every step says "this step follows the code path only".
- `confidence_flag` is set to `fallback`.

You must say yes to this. If you don't, the build stops with the reason `no-case`.

### 3. Your own picture idea

Give your own idea, for example "show it as a post office" or "make it like a factory line". **Your idea always wins** over the skill's ideas. The agent asks short questions about it: what the one travelling thing is, which part matters most, and what you want to understand at the end. If part of your idea doesn't match the files (for example, a step that does not exist), it writes the concern into `plan.md` and keeps your idea.

### 4. Pick up a stopped build

Every build keeps its own state in `build.json`. To continue a build:

```
"continue the context-anatomy build in context-anatomy/test-pipeline-20261212"
```

The agent runs `new_build.mjs show <build>`, tells you the stage and what comes next, and continues from there. Checks that were already run stay counted. If you start a new request for a part that already has a build folder, it asks once: continue that build, or start a new one (the new folder gets `-2`, `-3` and so on).

### 5. Change or add to an existing page

```
"add the review agent to the pipeline visualization"
```

Name the build folder, or let it find the one with the same name. It continues that build and changes only what you asked for. The checks run again at the end.

### 6. No browser: build now, verify later

Without Chrome or Chromium, the build still goes to the end of `polish`, and `check_numbers.mjs` still runs. `check_features.mjs` marks every check `not-run` and exits with code 3. The status is `no-browser`, and the reply tells you the page is unverified. To verify later, install a browser or set `CHROME_PATH`, then run:

```bash
node <skill folder>/scripts/check_features.mjs context-anatomy/<slug>
```

### 7. Run the scripts by hand (for developers)

You can use the scripts without an agent. This is useful for re-checking a build after you edit it, or for using the gatherer on its own:

```bash
SK=path/to/skills/context-anatomy/scripts

# make a build folder and read the system
node $SK/new_build.mjs init --root ./my-system --part "the review pipeline"
node $SK/gather_context.mjs ./my-system "the review pipeline" --out context-anatomy/the-review-pipeline-20261212

# re-check every number against its source file
node $SK/facts.mjs verify context-anatomy/the-review-pipeline-20261212

# rebuild the page after editing story.json or drawing.mjs (run inside the build folder)
cd context-anatomy/the-review-pipeline-20261212 && node build.mjs && cd -

# run both checks
node $SK/check_numbers.mjs context-anatomy/the-review-pipeline-20261212
node $SK/check_features.mjs context-anatomy/the-review-pipeline-20261212
```

Always run the scripts from your working folder, with the path to the skill's own `scripts/` folder. The build folder is made under your working folder (`./context-anatomy/<slug>/`).

## Why scripts, and what that means for different models

Most skills are mostly prompt. This one is mostly scripts, on purpose. The goal is that **a smaller model builds the same page as a bigger one.**

A model only knows what it reads. If each model searched your system its own way, a smaller model would miss files and a bigger one would find them, so the pages would differ. So the parts that decide quality are done by scripts that behave the same for every model:

| Job | Done by | Why it is a script |
|---|---|---|
| Finding the files that matter | `gather_context.mjs` | It ranks every doc, agent, script, config file, store and run against your words, the same way every time. It also lists "read next" files and the scripts those files call. |
| Keeping every number true | `facts.mjs` | A number goes on the page only after the script re-reads it from its source file. |
| Keeping the stages in order | `new_build.mjs` | A stage can't start until the previous one passes its exit condition. |
| Making the page features the same | the runtime in `assets/runtime/` | The Story bar, sidebar, zoom and break-down views are fixed code, copied into every build. |
| Proving it works | `check_features.mjs`, `check_numbers.mjs` | 16 feature checks and 1 number check, with pass or fail decided by an exit code, not by the model. |

**What the model still does:** it picks the picture idea, cuts the steps, writes the sidebar text, and draws the machine (`drawing.mjs`). That is where a stronger model can still write better explanations. The features and the numbers are the same either way.

**In testing,** Claude Sonnet built a full page for a real multi-agent system 3 times out of 3. Each build reached `verified`, with all 16 features passing and every number re-read from its file.

## The scripts

| Script | What it does | Exit codes |
|---|---|---|
| `scripts/gather_context.mjs <root> "<part>" [--out <build>] [--max-files 60000]` | Reads the system folder and writes `context.json` (a fixed format) and `coverage.md` (what it searched, found and did not find). It finds: docs; skill and agent definitions (name, model and tools from the frontmatter); scripts with their functions and the files that call them; config (`package.json`, `pyproject`, `*.toml`, compose files); data stores named in config and code; run and output folders with small samples; and candidate cases. It never reads `.env` files. Files over 5 MB are listed but not read. It follows symlinks and Windows junctions. | 0 written, 1 failed, 2 bad input |
| `scripts/new_build.mjs` | The only writer of `build.json`. Commands: `init`, `show`, `stage`, `status`, `approve`, `reject`, `error`, `attempt`. | 0 ok, 1 refused (reason printed), 2 usage, 4 a build with this name exists, 5 the folder exists without `build.json`, 6 Node too old |
| `scripts/facts.mjs` | The only writer of `facts.json` and `story.json`. `add` re-reads the source before saving a fact. Locators are `line:<n>`, `json:<pointer>` or `csv:<key column>=<value>:<column>`. `story` checks a draft before writing `story.json`. Other commands: `remove`, `list`, `verify`, `check-story`. | 0 ok, 1 failed |
| `scripts/check_numbers.mjs <build>` | No browser needed. Every fact must re-read from its source with the same digits. Every number in the page text must be a fact (the step counter and up to 20 marked interface numbers are the only exceptions). | 0 pass, 1 fail, 2 usage |
| `scripts/check_features.mjs <build>` | Opens the page in a hidden Chrome, checks all 16 features, and saves screenshots of every step at 3 screen sizes. | 0 pass, 1 fail, 2 usage, 3 no browser |
| `build.mjs` (inside each build folder) | Builds `index.html` from `story.json`, `facts.json` and `drawing.mjs`. It stops if a part is not drawn, or if a placeholder or pointer names no fact. | 0 ok, 1 stopped |

Three files are written **only** by scripts, never by hand: `build.json`, `facts.json` and `story.json`. Each script checks the file's format in code before writing.

## The build folder

Everything lives in `./context-anatomy/<slug>/`. The slug is the part's name in your words, in kebab-case, plus the start date, for example `test-pipeline-20261212`.

| File | What it holds |
|---|---|
| `index.html` | The page. One file. |
| `build.json` | The build's state: stage, status, flag, approval, check counts, last error. |
| `LOG.md` | One line per script run: `<time> \| <stage> \| <what> \| <result>`. |
| `context.json`, `coverage.md` | What the gatherer found, and what it searched and did not find. |
| `plan.md` | The approved plan: picture idea, parts, steps, the case, facts. |
| `facts.json` | Every number and pointer on the page, with its source file and locator. |
| `story.json` | The parts and the steps: titles, sidebars, mini pictures, pointers. |
| `drawing.mjs` | The machine drawing (optional: without it, a default machine is drawn). |
| `build.mjs`, `runtime/` | The page builder and the runtime, copied in from the skill. |
| `checks/features.json`, `checks/numbers.json` | The check results. |
| `shots/` | Screenshots: `<screen size>-s<step>.png`. |

## build.json: stages, status and flags

**status**

| Value | Meaning |
|---|---|
| `running` | Work is going on. |
| `waiting` | A question to you is open (the case, or the plan). |
| `stopped` | It stopped. The reason is in `last_error`. |
| `blocked` | The same check failed the same way twice in a row, so the breaker tripped. |
| `no-browser` | Built, but the feature check could not run. |
| `finished` | Stage `verified`. Done. |

**Stop reasons in last_error**

| Reason | Meaning |
|---|---|
| `no-case` | You didn't pick a case, or didn't accept a code-path build. |
| `gather-failed` | The gatherer exited with an error. |
| `not-found` | The part you named is not in the files. `coverage.md` shows what was searched. |
| `no-approval` | 3 plan rounds passed without a yes. |
| `<check id>: <reason>` | A check failed. |
| `breaker: <check id>` | The breaker tripped on that check. |
| `no-browser` | No Chrome or Chromium was found. |

**confidence_flag** (set when the build ends)

| Value | Meaning |
|---|---|
| `normal` | A real case, nothing missing. |
| `degraded` | At least one step shows "not found in the files", or there was no browser. This is honest, not broken: your system simply doesn't store that thing, and the page says so instead of making it up. |
| `fallback` | No real case. The page follows the code path only. |

**Limits:** each check runs at most 4 times per build. The plan can be asked at most 3 times.

## The checks

`check_features.mjs` gives each feature `pass`, `fail`, `not-run` or `n/a`:

| Check | What it proves |
|---|---|
| `story-bar` | The Story bar exists and plays. |
| `ticks-equal-steps` | One tick per step. |
| `scrub-follows-timeline` | Dragging the bar moves the machine to the same moment. |
| `play-auto-pauses` | Play stops at the next step. |
| `sidebar-every-step` | Every step has its sidebar sections. |
| `mini-picture-every-step` | Every step has a mini picture. |
| `where-to-check-every-step` | Every step has a `file:line` pointer. |
| `zoom` | Zoom and pan work. |
| `deep-link` | `#story=n` opens step n. |
| `reduced-motion` | Reduced motion is respected. |
| `viewports-no-hscroll` | No sideways scrolling at the 3 screen sizes. |
| `line-ends-zero` | No drawn line ends in the air: every line ends on an edge, a dot or an outline. |
| `console-clean` | No errors in the browser console. |
| `no-secrets` | No key, password, email address or private absolute path on the page. |
| `cdn-pinned` | The only outside script is GSAP at the fixed version. |
| `breakdowns-open` | Every break-down view opens. It is `n/a` only when `plan.md` says `Break-down views: none`. |

`check_numbers.mjs` is the extra check `numbers`, described in [The scripts](#the-scripts).

## Troubleshooting

| What you see | What to do |
|---|---|
| `new_build.mjs` exits 4 | A build with this name exists. Say whether to continue it or start a new one (`--new`). |
| `new_build.mjs` exits 5 | A folder with this name exists but has no `build.json`. The skill never touches it. Rename or move that folder. |
| `new_build.mjs` exits 6 | Node is older than 18. Update Node. |
| Status `stopped`, reason `not-found` | The part's words matched nothing. Read `coverage.md`, then use the name your files use. |
| Status `blocked` | A check failed the same way twice. Read `last_error` and `checks/*.json`, fix the cause, and ask the agent to continue. |
| Status `no-browser` | Install Chrome or Chromium, or set `CHROME_PATH`, then run `check_features.mjs` (see workflow 6). |
| `numbers` fails | A number on the page doesn't match its source anymore, often because the source file changed. Run `facts.mjs verify <build>` to see which one. |
| `SyntaxError: Unexpected token '??='` when installing | Your Node is too old for the installer. Install Node 22 (`nvm install 22`, or `conda install -c conda-forge "nodejs>=22"` inside a conda environment), then run the install again. |
| The page is blank offline | The page needs internet once, to load GSAP from cdnjs. |

## Versions

**1.0.0 (2026-12-12): first release**
- Builds a full page from a real case. A code-path build is offered when there is no case.
- 16 feature checks and 1 number check. Screenshots at 3 screen sizes.
- Tested: Claude Sonnet built a real multi-agent system's page 3 times out of 3. Trigger review: 8 of 8 right.
- Fixed after testing: a break-down piece's sidebar opened behind the break-down view, and step labels in the small step picture were cut off or overlapped.

**Not in 1.0.0:**
- a separate explorer for one data store;
- a switcher between days or cases;
- a separate list of calls.

**Planned:**
- **Unfinished workflows.** Each step is marked built, partial or planned, from evidence in the files. Planned steps are drawn as blueprint outlines with no numbers, and the progress percentage is counted from the steps, not guessed.
- **A live hook.** Fixed step ids, plus one input function, so a separate monitor can light up the page while your system really runs.

## Credits

The drawing kit and the headless-browser driver are vendored from [anatomy](https://github.com/wheresryan22/anatomy) by Ryan (MIT). The license is in `skills/context-anatomy/scripts/vendor/LICENSE-anatomy`.
