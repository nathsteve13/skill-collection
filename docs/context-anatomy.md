# context-anatomy: guide

context-anatomy turns one part of a real system into a page you can play. Your agents, scripts and data stores become parts of a small machine. One real case (a run, a record or an event) travels through the machine step by step, and every number on the page is read from your own files.

Each part also opens into its real pieces (the functions of a script, the tools of an agent, the columns of a store), and each step plays the pieces it uses, in order. In **live mode**, you can watch a real run move through the same page while it runs, follow one item through it, and query the run files.

```
/context-anatomy
"make a visualization of my backtest pipeline so I can understand it"
"I don't understand my ingest pipeline anymore, make it something I can play with"
"show me step by step how a failed prediction makes the learner run"
"add the review agent to the pipeline visualization"
"upgrade my pipeline visualization" / "add depth to my pipeline visualization"
"make my pipeline visualization live" / "let me watch run-01 live"
```

## Contents

- [What you get](#what-you-get)
- [What it needs](#what-it-needs)
- [Install](#install)
- [How a build works](#how-a-build-works)
- [Workflows](#workflows)
- [Depth: pieces and micro-processes (runtime 2)](#depth-pieces-and-micro-processes-runtime-2)
- [Live mode](#live-mode)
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
| **The machine** | An isometric drawing. Each part is a real part of your system. An agent is a person at a desk, with a tool rack (one canister per tool) and binders (one per section). A script is a stack of drawers or modules, one per piece. A database or a folder of runs is a set of drums or shelf boxes. The orchestrator is a console with lights. |
| **Layout** | `stations` (the default): one station per part on a base plate, with wires between them. `one-machine`: the parts stacked into towers, in step order, as one body. You pick it in the plan. |
| **The workpiece** | One card that travels from part to part. Its label says what it has become at each step, for example "a new run", then "3 prices", then "marked prices". |
| **Story bar** | One timeline for the whole page. Play, pause, and drag (scrub) it. Each tick is one step. Play stops by itself at the next step and opens that step's sidebar. "Play through" runs without stopping. There are also Prev and Next buttons and three speeds. |
| **Sidebar** | Opens for every step, with five sections: *What happens*, a mini picture, *The technical part*, *In this case* (the real values) and *Why it matters*. It ends with *Where to check*, which points at `file:line` in your code. A step that plays a micro-process also lists its pieces under *Inside the part*. An open sidebar always shows the step the Story is on, also while you drag the Story bar. |
| **Mini picture** | A small picture you can press, one for every step. The kinds are: a row of sub-steps, a real record, modes you switch, a slider around a real threshold, a flow, bars and check lamps. |
| **Micro-process** | When a step plays, its part opens. The pieces it uses light up in order, and a small token walks from piece to piece. It follows the Story bar, so dragging shows every moment. |
| **Break-down views** | Double-click a part to take it apart. *Take apart* lays the pieces out, *Reassemble* puts them back, and *Play this part* lights them in a step's order. Drag the pieces around, and tap a piece to read about it. |
| **Zoom** | Mouse wheel, trackpad pinch, two-finger pinch on a phone, drag to move, the + − Fit buttons, or the keys `+` `-` `0`. Part names stay small however far you zoom in: at most 14 px for a name and 11 px for its kind. In a close-up, names that would cover the opened pieces are hidden. |
| **Keyboard** | Space plays and pauses. The left and right arrows go to the previous and next step. |
| **Links to a step** | `index.html#story=5` opens step 5. `#breakdown=<id>` opens a break-down view. |
| **Reduced motion** | If your system asks for less motion, Play jumps from step to step without animation. A micro-process still plays, only the easing changes. |

The page works at laptop size (1366×768), desktop size (1920×1080) and phone size (390×844). These are checked on every build.

## What it needs

| Need | Why |
|---|---|
| **Node.js 18 or newer** | All the scripts are Node scripts. They use only Node's built-in modules, so there is no `npm install`. |
| **Node.js 22.5 or newer, for live mode only** | Live mode uses Node's built-in `node:sqlite` for the query bar. |
| **Chrome or Chromium** | Only for the browser checks (`check_features.mjs`, and `check_live.mjs` in live mode), which open the page in a hidden browser. Set `CHROME_PATH` if the browser is not found by itself. With no browser, you still get the page, but it is marked unverified. |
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
    B -->|case named| C
    B -->|case named only by kind| P[agent picks the case<br/>alternatives go in plan.md]
    B -->|no case named| Q1{{you pick a case}}
    P --> C
    Q1 --> C[plan<br/>picture idea, parts, steps, facts]
    C -->|you approve the plan| D[approved]
    C -->|you ask for changes| C
    D --> E[skeleton<br/>every part drawn]
    E --> F[steps<br/>every step with sidebar and mini picture<br/>pieces and micro-processes proposed]
    F --> G[polish<br/>motion, break-down views, zoom]
    G --> H[verified<br/>feature check and number check pass]
```

You answer in two places:

1. **Which case to follow.** There are three cases:
   - You named a real case: it is used.
   - You named a case only by its kind, for example "one failed prediction from run X": the agent picks the real candidate with the fullest trail. It puts its pick and up to 4 alternatives in `plan.md`, so you see them with the plan. **It asks no question before the plan.**
   - You named no case, or the case you named is not in the files: it lists up to 5 real ones it found and asks you to pick.
2. **The plan.** It shows the plan with every step's `file:line`, every part's real name (the script, the agent with its model, the store) and what the page will give you. **Nothing is drawn before you say yes.** You can ask for changes up to 3 times.

After your yes, it builds to the end without asking again.

| Stage | What happens | Done when |
|---|---|---|
| started | The build folder and `build.json` are made. | the folder exists |
| context | `gather_context.mjs` reads your system and writes `context.json` and `coverage.md`. | the script exits 0 |
| plan | The agent proposes 2–3 picture ideas, or works with yours, picks the layout, and writes `plan.md`. Every number and pointer is saved with `facts.mjs`, which re-reads the source file. | `plan.md` has all its parts and every fact is in `facts.json` |
| approved | Your explicit yes is recorded, with your words. | your yes is in `build.json` |
| skeleton | Every planned part is drawn. | `index.html` builds |
| steps | Every step gets its sidebar, mini picture and `file:line` pointers. Numbers are written only as fact placeholders like `{{F12}}`. `pieces.mjs propose` adds a break-down for every eligible part and a micro-process for every step on one; the agent renames the pieces and rewrites each line in plain words. | `story.json` passes its format check |
| polish | Motion, break-down views (one per eligible part, with its micro-process) and zoom are added. | the page rebuilds |
| verified | Both checks run. | `check_numbers.mjs` and `check_features.mjs` both exit 0 |

## Workflows

### 1. The normal build: follow one real case

Say what you want explained, and name a case if you have one:

```
"make a visualization of my test pipeline so I can understand it.
 Follow the failed run run-01."
```

Then you approve the plan (and pick the case, if you named none), and get the page. A full build of a real multi-agent system took about 25 minutes in testing (version 1.0.0).

If you say only what kind of case you want ("follow one failed prediction from run X"), the agent picks one and shows its pick and up to 4 others in the plan. To follow another one, name it when you answer the plan.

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

Name the build folder, or let it find the one with the same name. It continues that build and changes only what you asked for. The checks run again at the end. Step ids never change after the plan is approved: live mode points at them. To change a step, it keeps the id and changes the title.

### 6. Upgrade an older page: add depth

A page built before runtime 2 has no `runtime/VERSION` file. Its parts open only where the plan asked for it. To give every eligible part its pieces and every step its micro-process:

```
"upgrade my pipeline visualization"
"add depth to my pipeline visualization"
```

The agent runs `new_build.mjs upgrade <build>`. It:

1. backs up `index.html`, `story.json`, `plan.md`, `drawing.mjs`, `build.mjs` and `build.json` into `v1/` (then `v1-2`, and so on);
2. copies runtime 2 into the build;
3. runs `pieces.mjs propose` into `story.proposed.json`;
4. adds an "Upgrade" section to `plan.md`;
5. moves the build back to stage `plan`, status `waiting`.

**What it keeps:** the case, `facts.json`, the approved steps, and your own `drawing.mjs`. Your machine looks as it did before. Where your drawing does not draw a part's pieces, the build adds a pieces layer inside that part, shown only while the part opens (see [The pieces layer](#the-pieces-layer)). With `--new-drawing`, your `drawing.mjs` moves to `v1/` instead, and the default machine draws everything.

Check counts restart at 0; the old counts stay in `v1/build.json`. The agent describes the proposed pieces, shows you the Upgrade section, waits for one yes, and then builds and checks again.

### 7. Live mode: watch a run

```
"make my pipeline visualization live"
"let me watch run-01 live"
```

The build must be at stage `verified`. The agent writes the feeds, runs the live check, and replies with the command to start the server. See [Live mode](#live-mode).

### 8. No browser: build now, verify later

Without Chrome or Chromium, the build still goes to the end of `polish`, and `check_numbers.mjs` still runs. `check_features.mjs` marks every check `not-run` and exits with code 3. The status is `no-browser`, and the reply tells you the page is unverified. To verify later, install a browser or set `CHROME_PATH`, then run:

```bash
node <skill folder>/scripts/check_features.mjs context-anatomy/<slug>
```

### 9. Run the scripts by hand (for developers)

You can use the scripts without an agent. This is useful for re-checking a build after you edit it, or for using the gatherer on its own:

```bash
SK=path/to/skills/context-anatomy/scripts
B=context-anatomy/the-review-pipeline-20261212

# make a build folder and read the system
node $SK/new_build.mjs init --root ./my-system --part "the review pipeline"
node $SK/gather_context.mjs ./my-system "the review pipeline" --out $B

# list the eligible parts and their pieces (no writes), then propose break-downs and micro-processes
node $SK/pieces.mjs show $B
node $SK/pieces.mjs propose $B

# re-check every number against its source file
node $SK/facts.mjs verify $B

# rebuild the page after editing story.json or drawing.mjs (run inside the build folder)
cd $B && node build.mjs && cd -

# run both checks
node $SK/check_numbers.mjs $B
node $SK/check_features.mjs $B

# live mode (Node 22.5+): check the feeds, run the live check, then serve
node $SK/feeds.mjs verify $B
node $SK/check_live.mjs $B
node $SK/serve.mjs $B
```

Always run the scripts from your working folder, with the path to the skill's own `scripts/` folder. The build folder is made under your working folder (`./context-anatomy/<slug>/`).

## Depth: pieces and micro-processes (runtime 2)

Runtime 2 (the file `assets/runtime/VERSION` says `2`) goes one level deeper. Every eligible part opens into its real pieces, and every step on such a part plays the pieces it uses. A story for runtime 2 has `"schema": 2`. Builds without `runtime/VERSION` are runtime 1 and keep working as before.

### Which parts get pieces

`pieces.mjs` decides this the same way every time. The same code runs in `facts.mjs` and `check_features.mjs`.

1. The part's kind is script, agent, store or orchestrator.
2. Its source files are read: the files of its own `where` facts, the files named in its `real` text, and the files the steps on it point at.
3. Each file is split into sub-units:

| Kind | Sub-units |
|---|---|
| script | top-level functions and classes in code files |
| orchestrator | functions in code files; headings and numbered workflow steps in `.md` files |
| agent | each tool on the agent's tools line, and each heading |
| store | top-level keys of `.json`; records of `.jsonl`; columns of `.csv`/`.tsv`; the entries of a folder; `CREATE TABLE` statements in code |

4. A part with at least 2 sub-units is **eligible**. Its pieces are the sub-units ranked by importance (a step points at it, the part points at it, a step's text names it, then size), at most 24, shown in file order.

Every piece gets a `where` pointer, saved as a fact that is re-read from its source. `facts.mjs story` refuses a schema 2 story that drops an eligible part's break-down or a piece's `where`.

### The micro-process

A step on an eligible part has a `micro` list: 2 to 8 of that part's pieces, in the order they act. Each has a `say` of at most 240 characters, in plain words. `pieces.mjs propose` writes a first list. A line marked "check it" is a guess: the agent fixes the order and rewrites every line.

On the page, the step opens its part, lights each listed piece in order and moves a token between them. It is a pure function of Story time, so scrubbing shows every moment.

### The pieces layer

The default machine draws every piece inside its part. If your own `drawing.mjs` does not draw a part's pieces, `build.mjs` adds a generated pieces layer inside that part. It is hidden while the part is assembled. It shows, with its own close-up camera, only while the part opens, comes apart or plays its micro-process. A drawing that draws the pieces itself gets no layer.

`build.mjs` also stops the build when a step has `micro` on a part with no break-down, or when a `micro` piece is not drawn on the machine.

## Live mode

Live mode lets you watch a real run move through your page. It is optional and starts only when you ask ("make it live", "watch <run> live").

- It starts from a **verified** build. Without that, it stops with `not-verified`.
- It needs **Node 22.5 or newer**. Older Node stops it with `node-too-old-live`.
- It runs only while `serve.mjs` runs. There is no background task.
- It **never writes** `index.html`, `build.json`, `facts.json` or `story.json`. The server adds the live layer to the page when it sends it, so the file on disk stays the same.
- It reads files only: the run files that `live/feeds.json` names, inside the root folder and any read-only watch roots.

### What you see

| On the live page | What it does |
|---|---|
| **LIVE pill** | Shows that the page is live. |
| **Following live** | Each new event glides the Story to its step's marker. It moves only between real events and never invents progress. If you move the Story bar by hand, following pauses. *Back to live* starts it again. |
| **Beams** | A prediction (a "shot") flies from its step's part toward a target ring. When the outcome of the same item arrives, the beam lands. The miss is the distance between actual and predicted, inside or outside the low–high range. |
| **Card panel** | A list of traces. One trace is one item followed through the run (for example a prediction id). Its timeline shows time, step, kind, value and the source `file:row`. Clicking a row lights its part and moves the Story to that step. |
| **Verdicts** | A verdict (for example from an evaluator) is shown as the claim of its source, never as a fact. A finished trace with no verdict says "no verdict" and marks no part. |
| **Work log lane** | Real-time events that cannot be placed on the run's clock are shown and counted here. They are never dropped. |
| **Waiting banner** | Appears when no event came for `idle_after_s` seconds (default 300). It says when the last event came. |
| **Query bar** | Runs one `SELECT` or `WITH` statement over the run files. Results are capped at 500 rows. Saved queries run in one click. |

Every number on the live page comes from an event, a query result or `facts.json`.

### How it starts

| Step | What happens |
|---|---|
| **L1** | The agent checks that Node is 22.5 or newer and that the build is at stage `verified`. |
| **L2** | It finds the run's files (from `coverage.md`, `context.json` and the case's folder) and reads their real headers. It writes the feeds with `feeds.mjs add-source`, `add-table` and 2–4 saved queries with `add-query`. Files outside the root folder are added first as a read-only watch root. |
| **L3** | It runs `check_live.mjs` and looks at the `shots/live-*.png` screenshots. On a fail, it fixes one cause, usually the feeds, and runs it again. |
| **L4** | It replies with the command to start the server, and the check results. |

### The feeds

`live/feeds.json` says which run files feed the page. Only `feeds.mjs` writes it. Every change is checked against the real files first, and refused if it does not match.

| Part of feeds.json | What it is |
|---|---|
| **sources** | Files that make events. Each has a file (a path or a glob inside one folder name), a format (`csv`, `tsv`, `jsonl`, `json-dir` with one record per file, or `log` with a regex pattern), a time column, a kind (`start`, `end`, `value`, `shot`, `outcome`, `verdict`, `wait`) and a story step id. A trace column joins the files (for example a prediction id). |
| **tables** | Files the query bar can read. Every row also gets `_source` (`file:row`). The query bar also has a table `events`. |
| **queries** | Saved one-click queries. Each must be one `SELECT` or `WITH` that runs when it is saved. |
| **idle_after_s** | Seconds without an event before the page shows "waiting" (default 300). Set it with `feeds.mjs idle`. |
| **watch_roots** | Extra read-only folders outside the root folder, for example an ops folder or a WSL path. A file in one is named `<id>:<path>`. Nothing is ever written there. Facts and the static page keep the original root. |

A verdict source's step is the step the claim **blames**. A file whose only date is not when its row became known is a table, not a source.

**Required sources.** `feeds.mjs` decides from the run files what the feeds must have, and refuses feeds without it:
- If the run files have a predicted column and an actual column (each with a number in the first data row), a `shot` source and a way to land it are required.
- If a run folder holds an evaluations folder whose JSON records have a class, verdict, type or cause field, a `verdict` source is required.

If `feeds.mjs` refuses a source, the message names the wrong column, time or step. The agent fixes the draft, at most 4 tries per source. Then it stops with `feed-invalid`.

### The two clocks

A run can have two kinds of time:

| Clock | When | How events are ordered |
|---|---|---|
| `real` (default) | Times are when things really happened. | By real time. |
| `sim` | The run works on simulated dates, for example a backtest. Set `time.clock: "sim"` on the simulated-date sources. | The whole run replays on the simulated clock. |

In a sim run, real-time sources (agent calls, logs) need a `time.sim` join to be placed on the sim clock. There are three kinds:

1. a sim date column in the same row;
2. the same trace in a sim source (the earliest sim time of that trace);
3. a matching key in another source's column.

A source can list up to 4 joins; the first that finds a time wins. A real-time event that no join places goes to the card's **work log lane**.

### Serving the page

```bash
node <skill folder>/scripts/serve.mjs <build>                       # follow the files while the run writes them
node <skill folder>/scripts/serve.mjs <build> --replay --speed 60   # replay a finished run
```

| Option | What it does |
|---|---|
| (default) | **Watch.** Checks the feed files every 2 s and sends only new rows. A page that connects gets the last 200 events first. |
| `--replay` | Sends every event in time order. The wait between two events is their time gap divided by `--speed` (default 60), never longer than 5 s. |
| `--from <ISO>`, `--until <ISO>` | Cut the replay window. |
| `--port N` | Default 8787; `0` takes any free port. The bound URLs are printed as `LISTEN <url>`. |
| `--lan` | Also serves your home Wi-Fi, so a phone can open the page. A random token is printed **once** with the LAN URLs and kept in memory only, never in a file or `LOG.md`. Open the URL with `?t=<token>` once; it becomes a cookie. Without the token, every request gets 401. Without `--lan`, only 127.0.0.1 is served and no token is needed. |

The query bar runs on an in-memory copy of the tables and events, read-only, with at most 500 rows and a 10 s limit. Stop the server with Ctrl+C, or type `stop`. Requests are logged in `live/serve.log`.

`serve.mjs` exit codes: 0 stopped cleanly; 1 refused (`not-verified`, `feed-invalid`, `no-events` in a replay, port in use); 2 usage; 6 Node below 22.5.

### Live stop reasons

Live mode keeps its state in `live/live.json` (fields: `feeds_ok`, `attempts`, `last_error`, `last_check`), never in `build.json`.

| Reason | Meaning |
|---|---|
| `node-too-old-live` | Node is older than 22.5. |
| `not-verified` | The build is not at stage `verified`. |
| `feed-invalid` | `feeds.mjs verify` failed, after 4 tries on one source. |
| `no-events` | The feeds give zero events. |
| `<check id>: <reason>` | A live check failed. |
| `breaker: <check id>` | The same live check failed the same way twice in a row. |

## Why scripts, and what that means for different models

Most skills are mostly prompt. This one is mostly scripts, on purpose. The goal is that **a smaller model builds the same page as a bigger one.**

A model only knows what it reads. If each model searched your system its own way, a smaller model would miss files and a bigger one would find them, so the pages would differ. So the parts that decide quality are done by scripts that behave the same for every model:

| Job | Done by | Why it is a script |
|---|---|---|
| Finding the files that matter | `gather_context.mjs` | It ranks every doc, agent, script, config file, store and run against your words, the same way every time. It also lists "read next" files and the scripts those files call. |
| Finding each part's pieces | `pieces.mjs` | It decides which parts are eligible and which pieces they have by one fixed rule, and gives every piece a checked `where` pointer. |
| Keeping every number true | `facts.mjs` | A number goes on the page only after the script re-reads it from its source file. |
| Keeping the stages in order | `new_build.mjs` | A stage can't start until the previous one passes its exit condition. |
| Making the page features the same | the runtime in `assets/runtime/` | The Story bar, sidebar, zoom, break-down views and micro-processes are fixed code, copied into every build. |
| Proving it works | `check_features.mjs`, `check_numbers.mjs`, `check_live.mjs` | 18 feature checks, 1 number check and 13 live checks, with pass or fail decided by an exit code, not by the model. |

**What the model still does:** it picks the picture idea, cuts the steps, writes the sidebar text, names and describes the pieces, writes the micro-process lines, and draws the machine (`drawing.mjs`). That is where a stronger model can still write better explanations. The features and the numbers are the same either way.

**In testing (version 1.0.0),** Claude Sonnet built a full page for a real multi-agent system 3 times out of 3. Each build reached `verified`, with all 16 features of that version passing and every number re-read from its file.

## The scripts

| Script | What it does | Exit codes |
|---|---|---|
| `scripts/gather_context.mjs <root> "<part>" [--out <build>] [--max-files 60000]` | Reads the system folder and writes `context.json` (a fixed format) and `coverage.md` (what it searched, found and did not find). It finds: docs; skill and agent definitions (name, model and tools from the frontmatter); scripts with their functions and the files that call them; config (`package.json`, `pyproject`, `*.toml`, compose files); data stores named in config and code; run and output folders with small samples; and candidate cases. It never reads `.env` files. Files over 5 MB are listed but not read. It follows symlinks and Windows junctions. | 0 written, 1 failed, 2 bad input |
| `scripts/new_build.mjs` | The only writer of `build.json`. Commands: `init`, `show`, `stage`, `status`, `approve`, `reject`, `error`, `attempt`, `upgrade [--new-drawing]` (see [workflow 6](#6-upgrade-an-older-page-add-depth)). | 0 ok, 1 refused (reason printed), 2 usage, 4 a build with this name exists, 5 the folder exists without `build.json`, 6 Node too old |
| `scripts/facts.mjs` | The only writer of `facts.json` and `story.json`. `add` re-reads the source before saving a fact. Locators are `line:<n>`, `json:<pointer>` or `csv:<key column>=<value>:<column>`. `story` checks a draft before writing `story.json` (on schema 2 also the break-downs, the pieces' `where` and each `micro`). Other commands: `remove`, `list`, `verify`, `check-story`. | 0 ok, 1 failed |
| `scripts/pieces.mjs` | `propose <build> [--from <draft>] [--out <draft>]` writes `story.proposed.json`: schema 2, a break-down for every eligible part, a `micro` list for every step on one, layout `stations` unless set. It keeps a break-down whose pieces all have a `where`, and keeps an existing `micro`. `show <build>` lists the eligible parts and their pieces, with no writes. It never writes `story.json`. | 0 ok, 1 refused, 2 usage |
| `scripts/check_numbers.mjs <build>` | No browser needed. Every fact must re-read from its source with the same digits. Every number in the page text must be a fact (the step counter and up to 20 marked interface numbers are the only exceptions). | 0 pass, 1 fail, 2 usage |
| `scripts/check_features.mjs <build>` | Opens the page in a hidden Chrome, checks all 18 features, and saves screenshots of every step at 3 screen sizes. | 0 pass, 1 fail, 2 usage, 3 no browser |
| `scripts/feeds.mjs` | Live mode. The only writer of `live/feeds.json`. Commands: `add-source`, `add-table` (each `--json '<...>'` or `--from <file.json>`), `add-query --name --sql`, `watch-root --id --path`, `remove`, `idle <seconds>`, `list`, `verify`. `verify` re-reads the headers and up to 50 sample rows per source and table. | 0 ok, 1 refused or verify failed, 2 usage, 6 Node below 22.5 |
| `scripts/serve.mjs <build> [--port N] [--lan] [--replay] [--speed N] [--from <ISO>] [--until <ISO>]` | Live mode. Serves the page with the live layer added at response time. See [Serving the page](#serving-the-page). | 0 stopped cleanly, 1 refused, 2 usage, 6 Node below 22.5 |
| `scripts/check_live.mjs <build> [--from <ISO>] [--until <ISO>]` | Live mode. Runs `serve.mjs` as a fast replay on a free port, drives the live page in a hidden Chrome at 1366×768 and 390×844, talks to the server directly for the security checks, and writes `live/checks.json` and `shots/live-*.png`. | 0 pass, 1 fail or refusal, 2 usage, 3 no browser, 6 Node below 22.5 |
| `build.mjs` (inside each build folder) | Builds `index.html` from `story.json`, `facts.json` and `drawing.mjs`. It stops if a part is not drawn, if a placeholder or pointer names no fact, if a step has `micro` on a part with no break-down, or if a `micro` piece is not drawn. | 0 ok, 1 stopped |

Three files are written **only** by scripts, never by hand: `build.json`, `facts.json` and `story.json`. Each script checks the file's format in code before writing. In live mode, `live/feeds.json` and `live/live.json` are also never edited by hand.

## The build folder

Everything lives in `./context-anatomy/<slug>/`. The slug is the part's name in your words, in kebab-case, plus the start date, for example `test-pipeline-20261212`.

| File | What it holds |
|---|---|
| `index.html` | The page. One file. |
| `build.json` | The build's state: stage, status, flag, approval, check counts, last error. |
| `LOG.md` | One line per script run: `<time> \| <stage> \| <what> \| <result>`. |
| `context.json`, `coverage.md` | What the gatherer found, and what it searched and did not find. |
| `plan.md` | The approved plan: picture idea, layout, parts, steps, the case (and, for a case picked by kind, up to 4 alternatives), facts. An upgraded build also has an "Upgrade" section. |
| `facts.json` | Every number and pointer on the page, with its source file and locator. |
| `story.json` | The parts and the steps: titles, sidebars, mini pictures, pointers; on schema 2 also the break-downs and each step's `micro`. |
| `story.proposed.json` | The draft from `pieces.mjs propose` (or from `upgrade`), for the agent to edit before it is saved as `story.json`. |
| `drawing.mjs` | The machine drawing (optional: without it, a default machine is drawn). |
| `build.mjs`, `runtime/` | The page builder and the runtime, copied in from the skill. `runtime/VERSION` says `2` on a runtime 2 build. |
| `checks/features.json`, `checks/numbers.json` | The check results. |
| `shots/` | Screenshots: `<screen size>-s<step>.png`; in live mode also `live-*.png`. |
| `v1/` | Only after an upgrade: the old page and files, and the old check counts. |
| `live/` | Only in live mode: `feeds.json`, `live.json`, `checks.json`, `serve.log`. |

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

Live mode's stop reasons are in `live/live.json`, not here: see [Live stop reasons](#live-stop-reasons).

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
| `scrub-follows-timeline` | Dragging the bar moves the machine to the same moment. On schema 2, an open step sidebar also follows the scrubber and a seek to another step. |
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
| `breakdowns-open` | Every break-down view opens. It is `n/a` only when `plan.md` says `Break-down views: none` and no part is eligible. |
| `breakdown-coverage` | Every eligible part has a break-down. Every piece has a `where` pointer and is drawn inside its part. Each break-down opens, and *Reassemble* puts every piece back. |
| `micro-process-plays` | For each step with `micro`: scrubbing through the step lights each listed piece in order, with the token on it. No part name or kind label covers the opened pieces, and none is over 24 px tall on screen in that close-up. *Play this part* in the open break-down lights the same pieces in the same order, also with reduced motion. |

`breakdown-coverage` and `micro-process-plays` are `n/a` only on a runtime 1 build (no `runtime/VERSION`, story without `"schema": 2`). `micro-process-plays` is also `n/a` when no step has `micro`.

`check_numbers.mjs` is the extra check `numbers`, described in [The scripts](#the-scripts).

### Live checks

`check_live.mjs` writes `live/checks.json`, one result per id. Each id runs at most 4 times, with the same breaker as the build checks.

| Check | What it proves |
|---|---|
| `live-feeds-valid` | `feeds.json` matches the real files, and every watch root is read again. |
| `live-marker-moves` | Events move the Story to their step's marker. Moving the Story by hand pauses following, and *Back to live* returns to the last event's step. |
| `live-beam-lands` | A shot with its outcome lands as a beam on the target ring, with the miss and the in-range or out-of-range result the files give. The in-flight and landed counts match the files. |
| `live-card-trace` | A trace's rows are listed; clicking a row lights its part and moves the Story to its step. In a sim-clock run, the work log lane count is right. |
| `live-no-forced-culprit` | A verdict is shown as its source's claim, and a finished trace without a verdict marks no part. |
| `live-waiting-state` | After `idle_after_s` without an event, the waiting banner shows and names the last event. |
| `live-query-select` | The query bar runs a `SELECT` and the saved queries. |
| `live-query-write-refused` | Writes are refused, by the server and in the page (`DELETE`, `UPDATE`, `INSERT`, `DROP`, `ATTACH`, `PRAGMA`). |
| `live-local-only` | Without `--lan`, the server does not answer on a non-loopback address. |
| `live-lan-token` | With `--lan`: no token or a wrong token gets 401, the token URL works, and the token is in no file. |
| `live-phone-layout` | The live page does not scroll sideways at phone size, and the card panel and query bar work there. |
| `live-console-clean` | No errors in the browser console. |
| `live-static-unchanged` | `index.html` on disk did not change, and the served page is that file plus the live layer only. |

`n/a` is allowed only for:
- `live-local-only` and `live-lan-token`, when this machine has no non-loopback IPv4 address;
- `live-beam-lands`, when there is no shot source and the run files need none;
- `live-no-forced-culprit`, when there is no verdict and no finished trace without one, and the run files need no verdict source.

## Troubleshooting

| What you see | What to do |
|---|---|
| `new_build.mjs` exits 4 | A build with this name exists. Say whether to continue it or start a new one (`--new`). |
| `new_build.mjs` exits 5 | A folder with this name exists but has no `build.json`. The skill never touches it. Rename or move that folder. |
| `new_build.mjs` exits 6 | Node is older than 18. Update Node. |
| Status `stopped`, reason `not-found` | The part's words matched nothing. Read `coverage.md`, then use the name your files use. |
| Status `blocked` | A check failed the same way twice. Read `last_error` and `checks/*.json`, fix the cause, and ask the agent to continue. |
| Status `no-browser` | Install Chrome or Chromium, or set `CHROME_PATH`, then run `check_features.mjs` (see workflow 8). |
| `numbers` fails | A number on the page doesn't match its source anymore, often because the source file changed. Run `facts.mjs verify <build>` to see which one. |
| An old page has no pieces and no micro-process | It is a runtime 1 build. Ask to upgrade it (workflow 6). |
| After an upgrade, the machine looks the same | That is on purpose: your `drawing.mjs` is kept. The pieces show while a part opens. Use `upgrade --new-drawing` for the default machine instead. |
| Live mode stops with `node-too-old-live` | Install Node 22.5 or newer. |
| Live mode stops with `not-verified` | Finish the build first: both checks must pass. |
| Live mode stops with `feed-invalid` | Run `feeds.mjs verify <build>`. The message names the wrong column, time or step. |
| `serve.mjs` refuses with `no-events` | The replay found no events. Check the source files and the `--from` / `--until` window. |
| The phone page says 401 | Open the URL with `?t=<token>` that `serve.mjs --lan` printed. The token changes every time the server starts. |
| `SyntaxError: Unexpected token '??='` when installing | Your Node is too old for the installer. Install Node 22 (`nvm install 22`, or `conda install -c conda-forge "nodejs>=22"` inside a conda environment), then run the install again. |
| The page is blank offline | The page needs internet once, to load GSAP from cdnjs. |

## Versions

**Runtime 2 (2026-12-13, collection release 1.3.0): live mode and depth**
- Live mode: `feeds.mjs`, `serve.mjs`, `check_live.mjs` and the live layer (`live.js`, `live.css`), with 13 live checks. Watch or replay a run, follow traces, see beams land, query the run files. Two clocks (`real` and `sim`) with `time.sim` joins, and read-only watch roots.
- Depth: `pieces.mjs` gives every eligible part its pieces and every step its micro-process. Story schema 2, runtime `VERSION` 2, a pieces layer for owner drawings, label size caps, and a sidebar that follows the Story bar.
- `new_build.mjs upgrade` keeps your `drawing.mjs` unless you pass `--new-drawing`.
- Two new feature checks (`breakdown-coverage`, `micro-process-plays`); `scrub-follows-timeline` now also checks the sidebar. 18 feature checks in all.
- A case named only by kind is picked by the agent, with up to 4 alternatives in `plan.md`, and no question before the plan.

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

## Credits

The drawing kit and the headless-browser driver are vendored from [anatomy](https://github.com/wheresryan22/anatomy) by Ryan (MIT). The license is in `skills/context-anatomy/scripts/vendor/LICENSE-anatomy`.
