# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Developers who work with more than one coding agent (Claude Code, Codex, Grok Build and its CLI; Grok Build was Cursor until 30 Nov 2026) and collect agent skills from GitHub repositories and skills.sh. They find a good skill, use it once, and lose track of it; or they end up with several copies of the same skill in different folders and can't tell which one each agent actually reads.

## Product Purpose

Skill Layer has two parts that never talk to each other:

- **The hosted library** (skill-layer-five.vercel.app). Sign in with GitHub, paste a public GitHub repository, a skills.sh link or an `npx skills add` command, and the skills are saved as references. Group them into collections by kind of work, select skills or a whole collection, and copy the `npx skills add` commands for a project. Collections can be shared by link.
- **The local audit** (`npx skill-layer`). A read-only scan of the skill folders on the user's machine that shows which tool (Claude Code, Codex, Grok Build, Grok Build CLI) reads which copy, where copies with the same name disagree, what won't travel (metadata problems, format departures, missing linked files), and writes a fix prompt for the coding agent the user chooses. Report in the browser on 127.0.0.1, in the terminal, or as JSON.

Success: the skills worth reusing are one paste away from any project, and the user knows which copy each agent picks up.

## Positioning

A library of references, not an installer. Saving a skill never installs it; the skills CLI does the installing, in the project the user chooses. The audit only reads and never leaves the machine. A shared collection travels in the link's fragment, which browsers never send to a server.

## Operating Context

The library is used while setting up or working in a project: find a skill on GitHub or skills.sh, save it, later copy install commands into a terminal. The audit runs in the folder where the user starts their agents. Users live in terminals, editors and agent sessions; command lines and file paths are everyday material.

## Capabilities and Constraints

- Sign-in: GitHub only (Google disabled). Supabase Auth with server cookie sessions; library stored per account in Supabase Postgres.
- Inputs accepted: public GitHub repository URLs, skills.sh links, `npx skills add` commands.
- Audit: Node 22.13+, 24 or 26. Reports what each tool's documentation says it finds, not what a running session loaded. Never edits, moves or installs a skill.
- Terminology: "skill", "collection", "library", "install command", "audit", "copy", "fix prompt", "expected / conditional / disabled / unknown" location status.
- Open: no pricing, no team accounts, no usage numbers.

## Brand Commitments

- Name: "skill layer" set lowercase with a trailing period as the wordmark; "Skill Layer" in running text.
- Voice: the maker speaking in first person, honest and personal, saying why it exists, then plainly what it does. Talks in the reader's own words (skills, agents, repos, install commands, Claude Code / Codex / Grok Build). No hype, no invented claims. Confirmed sample: "I kept finding great skills on GitHub and losing them a week later. So I built a place to keep them."
- Visual: the user asked for a dark product (landing page and signed-in app), with grok.com/product/grok, grok.com/product/build, grok.com/product/bot and spacexsi.com as the craft bar.
- Open source, MIT. Repository: github.com/alainkaiser/skill-layer (public).

## Evidence on Hand

- Real skills used as examples: `frontend-design` and `canvas-design` (anthropics/skills), `impeccable` (pbakaus/impeccable).
- Real audit output format: README and `server/audit-text.ts`.
- Screenshots: `docs/screenshots/audit.png`, `docs/screenshots/welcome.png`.
- None: user counts, testimonials, logos, benchmarks, press. Do not fabricate any of these.

## Product Principles

1. References, not installs: never imply Skill Layer changes a machine or a project.
2. Show the real thing: commands, paths and output people can copy and recognise.
3. Honest and small: say what it does and what it doesn't, in the maker's voice.
4. Private by default: the audit stays local, shared links keep their contents out of the server.
