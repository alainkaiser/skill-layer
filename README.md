# Skill Layer

See which agent skills Claude Code, Codex, Grok Build (formerly Cursor) and the Grok Build CLI find on your machine, catch the copies that disagree, and keep the skills worth reusing in one library.

```bash
npx skill-layer
```

![Skill Layer audit: the deploy skill has two different definitions, read by different tools](docs/screenshots/audit.png)

## Audit the skills on your machine

Skills collect in `~/.claude/skills`, `~/.agents/skills`, `.cursor/skills`, `.grok/skills` and every project you work in. One name can point each tool at a different file. Run the audit in the folder where you start your agents:

- **Which tool reads which copy.** Each location is marked expected, conditional, disabled or unknown for Claude Code, Codex, Grok Build and the Grok Build CLI, based on their documentation, the folders Codex lists in practice, and your settings.
- **Where copies disagree.** Same name, different `SKILL.md`. Compare copies checks the whole folders and lists added, missing and changed scripts, references and assets.
- **What won't travel.** Metadata problems, departures from the Agent Skills format, and linked files that don't exist.
- **How to fix it.** Copy fix prompt hands a finding, with paths and evidence, to the coding agent you choose.

The audit is read-only. It never edits, moves or installs a skill, and the scan stays on your machine.

```bash
npx skill-layer                               # report in your browser, on 127.0.0.1
npx skill-layer audit                         # the same report in the terminal
npx skill-layer audit --json > audit.json     # full report for scripts and agents
npx skill-layer audit --project ~/code/shop   # audit another project
npx skill-layer audit --user-only             # skip project folders
```

```text
$ npx skill-layer audit
Skill Layer audit · 1 skill name to review
6 skill locations · user folders and ~/code/shop

  Claude Code     2 skills · 2 expected locations
  Codex           3 skills · 3 expected locations
  Grok Build      4 skills · 5 expected locations
  Grok Build CLI  4 skills · 5 expected locations

Different definitions (1)
  deploy
    ~/.agents/skills/deploy/SKILL.md
      read by Codex, Grok Build, Grok Build CLI
    ~/code/shop/.claude/skills/deploy/SKILL.md
      read by Claude Code, Grok Build, Grok Build CLI
    Grok Build: 2 copies may be found. Grok Build’s documentation doesn’t say which one is used.
    Grok Build CLI: 2 copies may be found. The Grok Build CLI’s documentation doesn’t say which one is used.

Also found: 0 skills with identical copies, 0 skills sharing one folder between tools, 5 skill names.
Expected discovery follows tool documentation, not what a running session loaded.
Run npx skill-layer to compare copies and copy fix prompts, or add --json for an agent.
```

Needs Node 22.22 or later, 24 or 26. The audit reports what each tool's documentation says it finds, not what a running session loaded.

## Keep a skill library

![Skill Layer library: a Frontend work collection with three skills and their install commands](docs/screenshots/welcome.png)

[skill-layer-five.vercel.app](https://skill-layer-five.vercel.app) keeps the skills you find on GitHub and skills.sh. Sign in with GitHub, then paste a public GitHub repository, a skills.sh link or an `npx skills add` command to save its skills.

- **Collections.** Group skills by kind of work, such as frontend or reviews.
- **Install commands.** Select skills or a whole collection and copy the `npx skills add` commands for a project.
- **Share by link.** The collection travels in the link's fragment, which browsers never send to a server.

Saving a skill never installs it. The [skills CLI](https://github.com/vercel-labs/skills) does the installing, in the project you choose.

## Development

```bash
npm ci
cp .env.example .env.local   # add the development Supabase URL and publishable key
npm run dev                  # http://127.0.0.1:5173
npm run check                # lint, types, tests and builds
```

Environments, migrations and releases are in [docs/maintaining.md](docs/maintaining.md).

## License

[MIT](LICENSE)
