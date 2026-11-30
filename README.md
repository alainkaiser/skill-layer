# Skill Layer

A hosted library of skill references and collections, with a separate local audit. Save skills you discover, select the ones you want for a project, and copy commands for the existing skills CLI. Skill Layer never runs installations.

## Open your library

Sign in with GitHub to use your personal library across devices. Your references and collections are stored in your account's Supabase database. A stale save is rejected with a reload instruction. Selection for commands is temporary and clears on reload.

Use **Export library** to download a JSON backup. **Restore from file…** previews a backup, including the `library.json` file from an earlier local installation, and asks before replacing your current library. Restore does not change the original file. Keep backups separately.

## Save and use skills

Paste a public GitHub `owner/repo`, repository/tree/SKILL.md URL, skills.sh skill link, or `npx skills add` command. Preview reads repository metadata without executing repository code. Choose the detected references and optionally assign collections.

Private repositories, local paths, other Git hosts, and plugin manifests are not supported. Lookup needs internet access and uses GitHub's API, anonymously unless the deployment sets `GITHUB_TOKEN`, so rate limits can apply. Each lookup allows up to 100 skills, 20,000 tree entries, 8 MiB of downloaded data, and 20 seconds; use a narrower repository path for larger sources. The saved library is limited to 1 MiB and 1,000 skills/collections.

Collection filters and searches preserve your selection. The selection bar offers Add to collections and Get commands, both including selected skills outside the current view. Adding to collections preserves existing memberships; a skill’s row menu manages that skill alone. Commands use `npx skills add <source> --skill <name>`; run them in the intended project directory. The skills CLI handles tool detection and selection. Conflicting install names must be reduced to one reference before commands can be copied.

For a whole collection, use Get collection commands in its header. This includes all its members even when search hides some, and leaves your broader selection untouched. If you organize skills before creating any collections, the dialog lets you name the first collection and add those skills in one step.

### Sharing a collection

Open a collection’s menu → **Share collection…** → **Copy link**, then send the link. The collection travels inside the link’s fragment, which browsers never send to a server. A recipient who opens it sees the import preview, after signing in if needed. **Copy as text** and **Import collection…** in the sidebar remain for pasting instead. Only that collection’s name and skill metadata are shared; local IDs, other memberships, audit results, and command selections are excluded.

Import creates an independent snapshot. Existing references keep the recipient’s metadata and memberships. A collection with the same name and references opens without another copy; a name used for different members gets an editable alternative. Nothing is installed, fetched from GitHub, or kept in sync. Install-name conflicts remain visible and must be resolved when preparing commands. A shared collection is limited to 512 KiB and must fit the recipient’s library limits.

Generated commands use POSIX shell quoting and line continuations (for example zsh, bash, or Git Bash). They are not PowerShell/cmd syntax. No installation command is executed by the app or its verification suite.

## Audit your local setup

Run `npx skill-layer` in the project folder where you start your tools. It opens the audit on a `127.0.0.1` URL with that folder filled in; choose **Run audit**. From a Skill Layer checkout, `npm run build` and `npm start` do the same. The hosted library does not connect to the local audit. Scanning is explicit and read-only; it never imports, removes, updates, or installs skills. Results stay in the current view and are not saved to the library.

`npx skill-layer audit` prints the same audit in the terminal. It includes the current folder as the project unless that folder is your home folder; pass `--project PATH` for another folder or `--user-only` to skip project folders. `--json` prints the complete report for scripts and coding agents, for example `npx skill-layer audit --json > skills-audit.json`. Run `npx skill-layer --help` for every option.

The audit checks `.agents/skills`, `.claude/skills`, `.codex/skills`, and `.cursor/skills` under your home and the selected project; the `.claude/skills` and `.agents/skills` folders of the project's parents up to its Git repository root; nested `.agents`, `.claude`, and `.cursor` skill folders inside the project; and the Claude Code managed and Codex admin folders. For each copy it shows whether Claude Code, Codex, and Cursor document that location: expected, conditional, disabled, unknown, or not listed. These expectations come from the tools' documentation, checked 2026-10-26, plus explicit settings it can read: `[[skills.config]]` entries in `~/.codex/config.toml`, and `skillOverrides` and `Skill(...)` deny rules in Claude Code's user, project, and local settings. They describe what a tool should find, not what a running session loaded.

Same-name notes follow the documentation: Claude Code prefers enterprise over personal over project skills sharing a folder name, Codex lists same-name skills side by side, and Cursor does not document its behavior. Copies in `~/.claude/skills/synced/` are marked as managed by Claude Code's claude.ai sync, so local edits can be overwritten.

The report distinguishes shared files reached through links, identical `SKILL.md` definitions in independent files, and same-name definitions with different contents. **Compare copies** checks complete folders on request: relative paths, sizes, line counts, and SHA-256 digests show added, missing, and changed scripts, references, and assets. Matching or shared `SKILL.md` files do not make the folders equal. Content-group and version numbers do not imply which copy is newer or preferred. Skill checks report metadata problems, departures from the Agent Skills name and description limits and field types (allowing documented tool extensions), and missing files named in explicit Markdown links or `agents/openai.yaml` icons. Paths mentioned in prose or code are not checked. Broken links, unreadable locations, and incomplete scans are listed separately.

**Copy fix prompt** copies a description of a finding, with its paths, tools, evidence, coverage, and uncertainty, for a coding agent you choose. Skill Layer never edits, removes, or installs skills and does not connect to agents; you decide what to paste and approve. Installation and updates remain the job of the skills CLI.

The audit does not inspect running sessions, plugins, bundled skills, account skills that have not synced, managed settings, custom locations, hidden folders, or `SKILL.md` files inside another skill's folder. It is not a security audit.

Each scan is bounded to eight directory levels, 5,000 entries, 2,000 skill locations, 256 KiB per definition, 16 MiB total, and a 20-second processing budget; the nested-folder search stops at six levels and 20,000 entries. Locations take turns and are scanned breadth-first, so one large location cannot use the whole budget before ordinary skills elsewhere are examined. Reaching a limit keeps collected results and marks unfinished locations as incomplete. A comparison is bounded to 16 copies, 4,000 files and folders per copy, 8 MiB per file, 64 MiB total, and 20 seconds. It accepts only copies from the current server's recent audit, never paths sent by the page, and skips a folder that changed since that audit. Files an incomplete comparison did not reach are shown as not compared rather than missing. File links inside a folder are compared by the content they reach; only sizes and digests are reported. Hidden directories are skipped; dependency/build directories are checked for their own `SKILL.md` before their contents are excluded. Folder and file symlinks are followed, but only regular files are read and scripts are never run. File identity is used to recognize sharing; on filesystems without usable inode identifiers, only the same resolved path can be recognized, not separate hardlink paths. Source text stays on the server; the UI receives names, paths, content-group labels, digests, and findings. Nothing is sent to an external service by an audit.

## Development and packaging

Use Node 26, the version CI and Vercel run (`.node-version`). The published `skill-layer` CLI supports Node 22.13 or later on the 22, 24 and 26 lines, as declared in `engines`. Install dependencies with `npm ci`. Copy `.env.example` to `.env.local`, fill in the development Supabase project URL and publishable key, then run `npm run dev`. The origin for local development is `http://127.0.0.1:5173`. Configure the Supabase GitHub provider and its callback separately. Apply the reviewed SQL files in `supabase/migrations` in filename order to a new project before using the library. Run each migration in one transaction. In the SQL Editor, wrap each file in `BEGIN;` and `COMMIT;`.

`npm run build` builds the hosted React Router app and the separate local audit. `npm start` launches the audit on loopback. Use `npm start -- --port 4189 --no-open` to select a port and print its URL without opening a browser, and `npm start -- audit` for the terminal report.

`npm run check` runs Biome, route type generation, TypeScript, the server and command tests, the hosted request tests, and both production builds. `npm run check:package` installs a disposable tarball and verifies its launcher, assets, notices, loopback protections, audit, and comparison. It requires registry access and replaces this checkout's `dist/` and `build/` outputs.

`npm run test:database` requires Docker and the `postgres:17-alpine` image. It creates a disposable database with no network access, applies every migration as a non-superuser, and verifies permissions, account isolation, account deletion, document validation, and overlapping saves. It removes the container and its temporary data afterward. This models Supabase's managed Auth schema permissions but does not replace verification against a hosted project. Run build and package checks sequentially because they share build outputs.

For Vercel, select the React Router framework. Vercel takes the Node version from `engines` and picks the newest listed line, Node 26; it does not move to a later major until `engines` lists it. Configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SKILL_LAYER_ORIGIN` in the intended deployment environment. Also set `GITHUB_TOKEN` to a fine-grained token with no repository permissions (public read only). Each lookup makes three GitHub API calls; without a token GitHub allows 60 per hour per IP, and Vercel functions share outbound IPs, so lookups fail early. The token is sent only to `api.github.com`. The origin must be the exact HTTPS host used to open the app, with no trailing slash. Add that origin's `/auth/callback` URL to Supabase's redirect allowlist. GitHub's OAuth callback remains `https://<project-ref>.supabase.co/auth/v1/callback`. Keep preview deployments protected, verify login and persistence on the selected host, then repeat those checks on the final production host before release. `npm start` is the local audit launcher, not the hosted server.

### Deployment environments

| Git branch | Vercel environment | Application origin | Supabase project |
| --- | --- | --- | --- |
| `develop` | Preview | `https://skill-layer-git-develop-webdigi.vercel.app` | `skill-layer-dev` (`gizvbwvadejifxbpcsfl`) |
| `main` | Production | `https://skill-layer-five.vercel.app` | `skill-layer-prod` (`cgrrvzncfxnruooadlnw`) |
| Local checkout | Development | `http://127.0.0.1:5173` | `skill-layer-dev` |

The Vercel Git integration deploys only `main` and `develop`. Use the stable origins above for sign-in; each deployment's generated URL is not an allowed application origin. Preview and local configuration use the development project's publishable key. Production has its own key and GitHub OAuth application. Accounts and libraries are separate between the two projects.

GitHub's Check workflow runs formatting, types, tests, builds, database migrations/isolation/concurrency, and installed-package verification. Vercel runs `check:build` before serving a deployment. Formatting runs against the Git checkout in GitHub because Vercel rewrites its configuration and creates build metadata before invoking the build command. Both paths share the same type, test, and build commands.

Develop changes on `develop`, verify that environment and its Check workflow, then merge into `main` to release. A ruleset on `main` and `develop` requires a pull request with one approval, resolved conversations, and passing `check` and `CLI on the oldest supported Node` jobs, and blocks force-pushes and deletion; repository admins can bypass it. Workflows from outside contributors' pull requests wait for approval. Database migrations remain an explicit release step: verify new migrations on development first, then apply compatible migrations to production before releasing code that needs them. Never point previews or local development at production. Schema files already applied through the SQL Editor must not be replayed blindly; SQL Editor execution does not populate Supabase CLI migration history.

`npm pack` creates a local package for the audit. It can be tried with `npx --package /absolute/path/skill-layer-0.1.0.tgz skill-layer`. The `skill-layer` name is free on npm but the package has **not been published**, so `npx skill-layer` works only after publication. The hosted app has not been deployed by these commands.

### Release checklist

1. Run `npm run check`, `npm run test:database`, and `npm run check:package` on Node 26, one after another.
2. Publish the audit with `npm publish` from a clean checkout of the release commit. `prepack` rebuilds `dist/` and `build/`. The hosted welcome page and Local audit view tell visitors to run `npx skill-layer`, so publish before deploying them to production.
3. Apply new migrations to `skill-layer-dev`, verify, then to `skill-layer-prod`, each in one SQL Editor transaction. As of 2026-11-30, every file in `supabase/migrations` is applied to both projects.
4. Set `GITHUB_TOKEN` for the Production and Preview environments in Vercel.
5. Merge `develop` into `main` after its Check workflow passes; Vercel deploys `main` to production.
6. When the app should be public, turn off Vercel Authentication for production in the project's Deployment Protection settings and keep previews protected.

Both Supabase projects are on the free plan, which pauses a project after about a week without activity. A paused production project makes sign-in and every library request fail. Resume it from the project's page in the Supabase dashboard; restoring takes a few minutes and keeps all data. Upgrading the organization to Pro removes the pause.

The hosted app uses React Router server rendering and Supabase Auth and Postgres. The local audit runs separately and never sends its scan to the hosted app. See [product decisions](PRODUCT-NOTES.md) and [the interface brief](design/README.md).
