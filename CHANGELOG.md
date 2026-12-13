# Changelog

## 1.3.0 (2026-12-13)

- context-anatomy has live mode. Watch a run move through your page while it runs, or replay a finished one. Follow one item through it, see predictions land on a target, and query the run files with one SELECT. New scripts: `feeds.mjs`, `serve.mjs` and `check_live.mjs`, with 13 live checks. It needs Node 22.5 or newer.
- context-anatomy pages have more depth (runtime 2). Every eligible part opens into its real pieces, and every step plays the pieces it uses, in order. New script: `pieces.mjs`. Two new checks: `breakdown-coverage` and `micro-process-plays`.
- context-anatomy can upgrade an older page. `new_build.mjs upgrade` keeps your own drawing unless you pass `--new-drawing`.
- In context-anatomy, part names stay small when you zoom in, and an open sidebar follows the Story bar when you drag it.
- context-anatomy no longer asks which case to follow when you name only its kind. It picks one and shows up to 4 others in the plan.
- Updated the guide [docs/context-anatomy.md](docs/context-anatomy.md) and the README.

## 1.2.0 (2026-12-12)

- Added the context-anatomy skill. It turns one part of a real system into a playable isometric page, from the system's own files, with every number checked against its source.
- Added the full guide [docs/context-anatomy.md](docs/context-anatomy.md): every workflow, script, stage, check and stop reason.
- Added context-anatomy to `.claude-plugin/marketplace.json` and to the README.

## 1.1.0 (2026-12-11)

- Renamed the repo from `skill-builder` to `skill-collection`.
- Removed the caveman skill. It was written by someone else, so it does not belong in my collection.
- Updated the README for the two skills I have now, with a usage section for agent-builder.

## 1.0.0 (2026-12-11)

- Moved all skills from `.claude/skills/` to `skills/`, so any agent can find and install them.
- Added install steps for `npx skills`, the Claude Code plugin marketplace, and manual copy.
- Added `.claude-plugin/marketplace.json`.
- Added an MIT license.
- skill-builder now writes new skills into the skills folder of the agent you use, and keeps test cases and notes in `skills-meta/` at the project root.
- `run_evals.py` can run tests with Claude Code, Codex or Gemini CLI (`--runner`).
- `references/data-sources.md` is now a template. My own version moved to `skills-meta/data-sources.md`.
- Moved test cases and notes from `.claude/skills-meta/` to `skills-meta/`.
- New short README. The long guide moved to `docs/`.
