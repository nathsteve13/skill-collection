# Steps and sidebars: writing story.json

This file answers one question: how to cut the Story into steps and write each step's sidebar and mini picture so the reader understands the real mechanism.

Read it at stage skeleton (parts) and stage steps (every step). `node scripts/facts.mjs story <build> <draft>` checks every rule marked "checked" and refuses the draft until it passes.

## 1. Cutting steps
- At least one step per real hand-off from plan.md. One action per step: one part acts, the workpiece changes once.
- A part that does two things gets two steps. A loop that runs many times gets one step for one pass, plus a step that says how it ends.
- A failure, retry or learning branch gets its own steps with `"branch": true` (its tick is marked on the Story bar).
- A thing the files do not show goes on its step as `"gap": "<what is missing>"`. The sidebar then says "Not found in the files: ..." and the build ends with flag `degraded`.
- Between 4 and 20 steps reads well. Checked: 1 to 80 steps; ids `a-z 0-9 -`; titles at most 80 characters.
- `duration` is the step's play time in seconds (1 to 8, default 2.4). `camera` is the part the camera frames at the step's end.
- A step id is permanent once the plan is approved: never rename it in a later change. Live mode points at step ids (live/feeds.json `step`, and the page's one live input `CA.live.event({t, trace, step, kind, ...})` moves the Story to that step's marker). A renamed id breaks the feeds. To change a step, keep its id and change its title.

## 2. story.json shape
```
{ "schema": 2, "layout": "stations" | "one-machine", "title", "case_label", "mode": "case" | "code-path", "level", "workpiece_start", "ui_numbers": [],
  "parts":      [ { "id", "name", "real", "kind", "what", "technical", "where": [where ids] } ],
  "breakdowns": [ { "id", "part", "title", "pieces": [ { "id", "name", "real", "unit", "what", "in_case", "where" } ] } ],
  "steps":      [ { "id", "title", "part", "camera", "duration", "branch", "workpiece", "gap",
                    "sidebar": { "what", "technical", "in_case", "why" }, "where": [where ids], "mini": { ... },
                    "micro": [ { "piece", "say" } ] } ] }
```
- `kind` is one of `agent`, `script`, `store`, `input`, `output`, `orchestrator`, `person`, `file`, `service`, `other`.
- A break-down has 2 to 24 pieces. Schema 2 (runtime 2): every eligible part has one, and every piece has a `where` pointer (`scripts/pieces.mjs propose` makes both; `facts.mjs story` refuses a story that drops one). The default machine draws the pieces inside their parts.
- `micro` (schema 2 only) is the step's micro-process: 2 to 8 pieces of the step's own part's break-down, in the order they act, each with a `say` of at most 240 characters in plain words (what that piece does to the workpiece in this step). The page opens the part, lights the pieces in that order and moves a token between them; the sidebar lists them under "Inside the part". A step on a part with no break-down has no `micro`. Write one for every step on an eligible part; start from the proposed list, fix its order, and rewrite each say.

## 3. Numbers and pointers (checked)
- Every number in any text is a placeholder `{{FACT_ID}}`. The page shows the fact's `display` and marks it.
- A digit written by hand is refused. The only exception: `ui_numbers`, at most 20 literal strings that are labels, not values (for example a version name "v2" or a file name "step_3.py"). Prefer a fact.
- A run id, a date or a count is a value: make it a fact.
- `where` lists "where" facts. Add one with `facts.mjs add <build> --id W1 --kind where --source <file> --locator line:<n> --value "<text on that line>"`. The page shows `<file>:<n>`. When the line moves, `check_numbers.mjs` fails, so the pointer can never go stale silently.
- Fact sources: `line:<n>`, `json:<pointer>` (a .jsonl file is an array of its lines), `csv:<key column>=<value>:<column>`. `--display` sets a rounding, for example value `0.73214` with display `0.73`.

## 4. The sidebar: five sections
Every step's sidebar has these sections, in this order (checked by `sidebar-every-step` and `where-to-check-every-step`):

| Section | Field | Holds | Limit |
|---|---|---|---|
| What happens | `what` | the action in plain words: who does what to the workpiece | 320 chars |
| (mini picture) | `mini` | one small thing to press that shows the mechanism | see section 5 |
| The technical part | `technical` | the real mechanism: function, rule, model, tool, file format, threshold | 650 chars |
| In this case | `in_case` | the real values of this case, as facts | 450 chars |
| Why it matters | `why` | what would go wrong without this step, or what it makes possible | 300 chars |
| Where to check | `where` | file:line pointers, from facts | 1 or more |

The limits keep each sidebar to about one phone screen.

## 5. Mini picture kinds (checked)
| kind | Fields | Use it for |
|---|---|---|
| `steps` | `items` 2-8 `{label, say}` | a short sequence inside the step; a dot walks along it |
| `rows` | `rows` 1-8 `{key, value, say?}`, `caption?` | a real record: tap a row to read it |
| `toggle` | `items` 1-10 labels, `states` 2-4 `{label, say, on: [item indexes]}` | modes or settings: each state lights some items |
| `slider` | `label`, `min`, `max`, `step?`, `value` (fact id), `threshold?` (fact id), `threshold_label?`, `unit?`, `below`+`above` or `at` | a what-if around a real value and a real threshold |
| `flow` | `from`, `to`, `items` 1-6, `say` | things moving from one part to the next |
| `bars` | `bars` 2-8 `{label, value (fact id), say?}`, `say?` | comparing real values |
| `lamps` | `lamps` 1-8 `{label, pass, say}`, `say?` | a list of checks that pass or fail |

Pick the kind that shows the mechanism, not decoration. A threshold rule is a `slider`; a record is `rows`; a set of checks is `lamps`.

## 6. Plain language WITH the technicality
The default reader reads intermediate English and wants the real mechanism. Both rules hold at once:
- Short plain sentences: one idea each, at most about 15 words. `facts.mjs` warns past 22 words.
- Common words first; then the technical term in brackets: "a small program (script)", "the rule that says stop (threshold)".
- Keep every technical detail: the function name, the file and line, the real number, the model name, the tool, the file format. Explain each one in plain words. Never drop a detail to make the text simpler.
- Say what the part does, then how it does it, then what it means for this case.
- No filler ("simply", "basically", "seamlessly"), no marketing words, no jokes that hide the point.

Bad (too vague):
> The checker validates the data and ensures quality.

Bad (technical, not explained):
> price-checker (sonnet, Read/Grep) applies THRESHOLD to prices.csv.

Good:
> The checker reads the price table (prices.csv). It compares each price with a fixed line (THRESHOLD = {{THR}}). A price above the line gets a mark. AAA is {{AAA}}, so AAA gets a mark.

Bad "Why it matters":
> This step is important for the pipeline.

Good:
> Without the mark, a person must read every price. With it, they read only the {{NFLAG}} high ones.

## 7. Parts and pieces
- A part's `what` says what it is in plain words; `real` is its real name (file, agent or store name); `technical` holds its model, tools or format.
- A part's `where` points at its definition (the agent file's name line, the function's def line).
- Clicking a part opens its own sidebar with its steps; clicking a break-down piece opens the piece's sidebar.
