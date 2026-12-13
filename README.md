# Skill Collection

This is where I keep the agent skills I build. You can use them in Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, OpenCode and other AI coding agents.

Each skill is a folder with a `SKILL.md` file. This is the open [Agent Skills](https://agentskills.io) format, so any agent that supports it can load these skills.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Agent Skills](https://img.shields.io/badge/format-Agent%20Skills-8A2BE2.svg)](https://agentskills.io)
[![Check skills](https://github.com/nathsteve13/skill-collection/actions/workflows/validate.yml/badge.svg)](https://github.com/nathsteve13/skill-collection/actions/workflows/validate.yml)

## Skills

| Skill | What it does | Works with |
|---|---|---|
| [skill-builder](skills/skill-builder) | Helps you design, build and test a new skill. It asks you questions first, checks your idea, and only writes files after you agree. | Any agent |
| [agent-builder](skills/agent-builder) | Turns a workflow spec into a set of agents, with an orchestrator that runs them in order. | Claude Code only |
| [context-anatomy](skills/context-anatomy) | Turns one part of your real system (its agents, scripts, stores and runs) into a playable isometric page that explains it step by step, with every number read from your files. | Any agent (needs Node 18+) |

I will add more skills here over time.

## Install

### Option 1: any agent, with `npx skills`

You need Node.js 22 or newer.

```bash
# install all skills into your current project
npx skills add nathsteve13/skill-collection

# install only one skill, for one agent
npx skills add nathsteve13/skill-collection --skill skill-builder -a codex

# install for all your projects (global)
npx skills add nathsteve13/skill-collection -g
```

The tool asks which agents you use and puts the skills in the right folder for each one.

### Option 2: Claude Code plugin

Run these inside Claude Code:

```
/plugin marketplace add nathsteve13/skill-collection
/plugin install skill-builder@nathsteve13-skills
/plugin install agent-builder@nathsteve13-skills
/plugin install context-anatomy@nathsteve13-skills
```

### Option 3: copy the folder

Copy a folder from `skills/` into the skills folder of your agent:

| Agent | In one project | For all projects |
|---|---|---|
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |
| Codex | `.agents/skills/` | `~/.agents/skills/` |
| Cursor | `.agents/skills/` | `~/.cursor/skills/` |
| Gemini CLI | `.agents/skills/` | `~/.gemini/skills/` |
| GitHub Copilot | `.agents/skills/` | `~/.copilot/skills/` |
| OpenCode | `.agents/skills/` | `~/.config/opencode/skills/` |

For example:

```bash
git clone https://github.com/nathsteve13/skill-collection
cp -r skill-collection/skills/skill-builder your-project/.agents/skills/
```

## skill-builder

Start it with a command, or just say what you want:

```
/skill-builder
/skill-builder my-idea.md
"let's create a new skill"
"learn from this YouTube transcript, then let's build a skill"
"my commit-message skill didn't trigger when I said 'write the commit', fix it"
```

Most tools can write a skill file in a few seconds. The problem is that these quick skills are often not useful, and sometimes they make the agent worse. skill-builder is slower on purpose:

1. **It asks before it writes.** It interviews you about the idea and checks it against your real project.
2. **It can say no.** If the agent can already do the job without a skill, it tells you and stops. It tests this, it does not just guess.
3. **It tests what it builds.** Every new skill gets test cases. Results are written down, including the failures.

```mermaid
flowchart LR
    A[Your idea] --> B[0. Understand the idea]
    B --> C[1. Ask questions]
    C -->|not worth building| X[Stop and explain why]
    C --> D[2. Design]
    D --> E[3. You approve]
    E --> F[4. Build]
    F --> G[5. Test]
    G --> H[6. Final check]
```

You only need to answer in three places: when it checks that it understood your idea, when you approve the design, and when testing needs more budget.

Full guide: [docs/skill-builder.md](docs/skill-builder.md)

## agent-builder

Start it with `/agent-builder`. It never starts by itself.

```
/agent-builder
"turn this spec into agents"
"I need an orchestrator agent for this workflow"
```

You give it a workflow spec, or it helps you write one first. Then it:

1. **Gives each agent one job.** If a job needs two sentences to explain, it becomes two agents.
2. **Builds one piece at a time.** Each agent, the orchestrator and the tests are built and checked one by one.
3. **Keeps a build record.** Every piece is marked as verified, blocked, or something else. If the build stops in the middle, it continues from that record.

It only works in Claude Code, because it writes Claude Code subagents into `.claude/agents/`.

Full guide: [docs/agent-builder.md](docs/agent-builder.md)

## context-anatomy

Start it with `/context-anatomy`, or just say what you want:

```
/context-anatomy
"make a visualization of my backtest pipeline so I can understand it"
"show me step by step how a failed prediction makes the learner run"
"add the review agent to the pipeline visualization"
"make my pipeline visualization live"
```

It reads your system's files (it never connects to a database or a service) and builds one standalone `index.html`:

1. **Your system becomes a machine.** Agents are people at desks, scripts are machines, stores are cabinets. One real case travels through it as a card. Each part opens into its real pieces (functions, tools, columns), and each step plays the pieces it uses, in order.
2. **You play it.** A Story timeline you can play, pause and drag. Every step opens a sidebar with a small picture you can press, the technical part, the real values of the case, and the `file:line` to check.
3. **Every number is true.** Each number is re-read from its source file before it goes on the page, and the page is checked by scripts: 18 feature checks and 1 number check.

It is mostly scripts, not prompt, so a smaller model builds the same page as a bigger one. You answer in two places: which real case to follow, and whether you approve the plan. Nothing is drawn before you say yes.

**Live mode** (on request): watch a real run move through the same page while it runs, or replay a finished one. Follow one item through it and query the run files. It needs Node.js 22.5 or newer, and it never changes the page file.

It needs Node.js 18 or newer, and Chrome or Chromium for the last check.

Full guide, with every workflow and script: [docs/context-anatomy.md](docs/context-anatomy.md)

## Repository layout

```
skills/                  the skills (this is what people install)
  skill-builder/
  agent-builder/
  context-anatomy/
skills-meta/             test cases and build notes (not installed with the skills)
  evals/                 test cases for each skill and their results
  notes/                 design notes from each build
docs/                    longer guides
.claude-plugin/          plugin list for Claude Code
```

Test cases and notes stay outside the skill folders. That way, people who install a skill only get the files the agent needs.

## Run the tests

From the root of this repo:

```bash
# check the test runner itself (no agent needed)
python skills/skill-builder/scripts/run_evals.py --self-test

# run the skill-builder test cases with Claude Code
python skills/skill-builder/scripts/run_evals.py --skill skill-builder

# or with Codex or Gemini CLI
python skills/skill-builder/scripts/run_evals.py --skill skill-builder --runner codex
```

## Credits

- Philipp Schmid, ["Don't Ship Skills Without Evals"](https://www.philschmid.de/testing-skills): testing skills, the two types of skills, and checking the skill without loading it.
- [mattpocock/skills](https://github.com/mattpocock/skills): the question rounds and the cleanup steps.
- Anthropic's docs on writing skills and on long-running agents.

## License

MIT, see [LICENSE](LICENSE).
