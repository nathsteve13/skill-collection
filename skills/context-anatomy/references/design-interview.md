# Design interview: from the gathered files to an approved plan

This file answers one question: how to turn context.json into a picture plan that the user approves before any drawing starts.

Read it at stage context, before writing plan.md.

## 1. Read before proposing
- Read coverage.md first. It says what was found, what was not found, and which files to read next.
- Read every file under "Read next" in coverage.md. Read the skill or script that starts the process to its end.
- Find the real orchestrator (the part that decides what runs next). Check it in the files: in context.json, `agents[].named_by` and `scripts[].callers` show who calls whom. Never guess a foreman.
- Write down every real hand-off: part A gives something to part B. Each hand-off becomes at least one step.
- Note every gap. A gap is a thing the process needs that the files do not show. It goes on its step as `gap` ("Not found in the files: ...").

## 2. Picture ideas
The user's own idea always wins. Two paths:

**The user has an idea.** Dig into it with one question at a time:
- What is the workpiece (the one thing that travels)?
- Which part matters most to the reader?
- What does the reader want to understand at the end?
Keep the idea. If a part of it fights the files (for example it shows a step that does not exist), write the concern in plan.md under "## Picture idea" and keep going.

**The user has no idea.** Offer 2 or 3 ideas, one line each, plus why each fits this system. Good ideas are real places with real work in them:
- a workshop line: machines in a row, one card moves from bench to bench;
- a post office: letters are sorted, stamped, checked and filed;
- a kitchen: an order comes in, cooks prepare it, a checker tastes it, it goes out.
Pick ideas where the number of stations matches the number of real parts. Never offer abstract floating layers.

**Layout.** Offer the two layouts in one line each and record the choice in plan.md as `Layout: stations` or `Layout: one-machine` (story.json `layout`):
- `stations` (default): one station per part on a base plate, wires between them. Best when the parts are many or work apart.
- `one-machine`: the parts stacked into towers in step order, as one body. Best for a short pipeline the reader should feel as one machine.
Either way every eligible part opens into its real pieces (scripts/pieces.mjs proposes them at stage steps).

## 3. Mapping rules
| In the system | On the page | Part `kind` |
|---|---|---|
| An agent, a model call, a reviewer | a person at a desk (the crew) | `agent` or `person` |
| The orchestrator (the real one, checked in files) | the foreman: a console with lights | `orchestrator` |
| A script, a function, a job | a machine | `script` |
| A database, a vector store, a ledger, a folder of runs | an object that holds things: drums, shelves, a cabinet | `store` |
| An input file, a download, a user request | a tray at the edge of the machine | `input` |
| A report, a page, a final file | an output tray | `output` or `file` |
| A web service or API the system calls | a hatch in the wall | `service` |

- Draw a store from config and compose files only. Never connect to it.
- **One workpiece.** One card travels through the whole Story. Its label says what it has become at each step (`workpiece` on the step): "a new run", "3 prices", "marked prices".
- **One step per real hand-off**, at least. A part that does two things gets two steps.
- **Origin colours.** Each input gets its own colour (the default machine gives `input` parts the classes `origin o1` to `o5`). The sidebar of a step that uses an input names where it came from.
- **Failure or learning branch.** When the case has a failure, a retry or a learning loop, open it step by step as its own steps with `"branch": true`. Never hide it in one sentence.
- **Trace one item.** A strong pattern: follow one real record from start to end, and show its real values at each step.
- **Store explorer.** For a system built around one store, the plan may propose a separate view of that store (its tables or folders, one real record). The v1 runtime has no store explorer, no day or case switcher and no separate calls list; a plan that proposes one builds it in drawing.mjs or names it as later work.

## 4. The case
- One real case: a run, a record or an event from context.json `cases`.
- The user named a case that is not in context.json: list up to 5 real candidates (id, path, label) and ask once.
- context.json has no case at all: offer a code-path-only build once. A yes makes the build `mode: "code-path"` and flag `fallback`; every step then says it follows the code path only.
- Every value the page shows comes from this case or from the code, through facts.json.

## 5. Reader defaults
- Ask the reading level once. The default is "plain short sentences, technical term in brackets". A level the user names is used as given.
- The reader learns by playing. Each step answers "what happens here, and why does it matter?" and gives one thing to press.
- Spark curiosity: start the Story with the real event, not with a definition.

## 6. plan.md format
`node scripts/new_build.mjs stage <build> plan` refuses a plan.md without these parts:

```
# Plan: <the part>

## Picture idea
<one paragraph; the user's idea or the chosen one; concerns, if any>

## Parts
- <id>: <real name> (<kind>): what it does

## Steps
1. <title>: <part id>, the hand-off, the workpiece after it

## The case
<case id, its path, why this one>

## Facts
- F1 = 89.80 (runs/x/run.json json:/score)
- W1 = scripts/run.py:42 (where: line holds "def run")

Break-down views: none
```
- `## Facts` lists every fact id the page needs, one line each: `- <ID> = <value> (...)`. Add each with `node scripts/facts.mjs add` before running `stage <build> plan`.
- The last line is `Break-down views: none` or `Break-down views: <id>, <id>`. A break-down view opens one part into its pieces. On runtime 2 every eligible part gets one (the rule is in the header of `scripts/pieces.mjs`); list the eligible parts here; add others only when their pieces are the explanation.

## 7. Asking for approval
- Show the picture idea, the parts with their mapping, the numbered steps and the case. Keep it to one screen.
- Ask one question: "Build this plan?"
- Explicit yes: the reply accepts the plan and asks for no change. Record it with `new_build.mjs approve <build> --words "<reply>"`.
- Anything else is a change request: revise plan.md, record it with `reject --words`, run `stage <build> plan` again, ask again. After the third ask without a yes: `error <build> no-approval`.
