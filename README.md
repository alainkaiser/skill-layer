# Skill Layer

A local library of skill references and collections. Save skills you discover, select the ones you want for a project, and copy commands for the existing skills CLI. Skill Layer never runs installations.

## Run locally

Use Node 24 or newer.

```sh
npm install
npm run build
npm start
```

The launcher opens your browser and prints the local URL. Use that exact `127.0.0.1` URL. To choose a port or skip opening the browser:

```sh
npm start -- --port 4189 --no-open
```

Your library starts empty. References and collections are saved in `~/.local/share/skill-layer/library.json` on macOS/Linux, or `%LOCALAPPDATA%/skill-layer/library.json` on Windows. `XDG_DATA_HOME`, `SKILL_LAYER_DATA_DIR`, and `--data-dir PATH` can change the location; the launcher prints the actual path. One server can open a library at a time. Multiple tabs can use that server; a stale save is rejected with a reload instruction.

Selection for commands is temporary and clears on reload. Saved references and collections survive browser and server restarts. Existing unreadable data produces an error rather than being replaced with an empty library. Back up the library file yourself; synchronization and automatic backups are not included.

## Save and use skills

Paste a public GitHub `owner/repo`, repository/tree/SKILL.md URL, skills.sh skill link, or `npx skills add` command. Preview reads repository metadata without executing repository code. Choose the detected references and optionally assign collections.

Private repositories, local paths, other Git hosts, and plugin manifests are not supported. Lookup needs internet access and uses GitHub's unauthenticated API, so rate limits can apply. Each lookup allows up to 100 skills, 20,000 tree entries, 8 MiB of downloaded data, and 20 seconds; use a narrower repository path for larger sources. The saved library is limited to 1 MiB and 1,000 skills/collections.

Collection filters and searches preserve your selection. The selection bar offers Add to collections and Get commands, both including selected skills outside the current view. Adding to collections preserves existing memberships; a skill’s row menu manages that skill alone. Commands use `npx skills add <source> --skill <name>`; run them in the intended project directory. The skills CLI handles tool detection and selection. Conflicting install names must be reduced to one reference before commands can be copied.

For a whole collection, use Get collection commands in its header. This includes all its members even when search hides some, and leaves your broader selection untouched. If you organize skills before creating any collections, the dialog lets you name the first collection and add those skills in one step.

### Sharing a collection

Open a collection’s menu → **Share collection…** → **Copy collection**, then send the copied text. The recipient chooses **Import collection…** in the sidebar, pastes it, and previews the name and references before adding it. Only that collection’s name and skill metadata are shared; local IDs, other memberships, audit results, and command selections are excluded.

Import works offline and creates an independent snapshot. Existing references keep the recipient’s metadata and memberships. A collection with the same name and references opens without another copy; a name used for different members gets an editable alternative. Nothing is installed, fetched from GitHub, or kept in sync. Install-name conflicts remain visible and must be resolved when preparing commands. A shared collection is limited to 512 KiB and must fit the recipient’s library limits.

Generated commands use POSIX shell quoting and line continuations (for example zsh, bash, or Git Bash). They are not PowerShell/cmd syntax. No installation command is executed by the app or its verification suite.

## Audit your local setup

Open **Local audit** and choose **Run audit**. Add an absolute project folder path (or `~/...`) to include that project's skill directories. Scanning is explicit and read-only; it never imports, removes, updates, or installs skills. Results stay in the current view and are not saved to the library.

The audit checks `.agents/skills`, `.claude/skills`, `.codex/skills`, and `.cursor/skills` under your home and the selected project. It distinguishes shared files reached through links, identical `SKILL.md` definitions in independent files, and same-name definitions with different contents. Content groups show which copies match; their numbers do not imply versions or a preferred copy. It also reports broken links, malformed or mismatched metadata, unreadable locations, and incomplete scans. Shared links are normal and are not cleanup recommendations.

For direct personal/project `.claude/skills` entries with the same folder name, the report explains Claude Code's documented precedence. Other name collisions are possibilities, not proof of an override. The audit does not inspect active sessions, tool settings, plugin caches, bundled or managed skills, custom roots, parent or nested project roots, or supporting resources. It is not a security audit. Review the full folders before removing a copy manually.

Each scan is bounded to eight directory levels, 5,000 entries, 2,000 skill locations, 256 KiB per definition, 16 MiB total, and a 20-second processing budget. Reaching a limit keeps collected results and marks unfinished locations as incomplete. Broken links and cycles are reported separately from missing coverage. Hidden directories are skipped; dependency/build directories are checked for their own `SKILL.md` before their contents are excluded. Folder and file symlinks are followed, but only regular `SKILL.md` files are read. File identity is used to recognize sharing; on filesystems without usable inode identifiers, only the same resolved path can be recognized, not separate hardlink paths. Source text stays on the server; the UI receives names, paths, content-group labels, and findings. Nothing is sent to an external service by an audit.

## Development and packaging

After the initial build, `npm run dev` starts the local API and the React Router development server at `http://127.0.0.1:5173`. Both use the same library location by default. Set `SKILL_LAYER_DATA_DIR` to a temporary directory for experiments. Stop another Skill Layer server using that library first.

`npm run check` runs Biome, route type generation, TypeScript, server/command tests, and the production UI build. `npm run fix` applies formatting and safe lint fixes.

`npm run check:package` builds and installs a disposable tarball, checks runtime dependencies, third-party notices, the npm bin and UI assets, verifies API access protection, and tests saving and restarting with an isolated library and home directory. The build replaces this checkout's `dist/` and `build/client/` files: stop any server serving this checkout, or run the check from a separate checkout. It requires registry access to install the package dependencies and removes its temporary files on completion.

The app uses React, React Router SPA framework mode, Tailwind CSS, Base UI, and Lucide. Webdigi's navy and self-hosted Geist carry through the compact interface. A Node server owns local persistence and read-only source resolution. Browser dependencies are bundled at build time. The package retains YAML for the server and isbot because React Router's default build entry requires it in runtime dependencies. Builds generate bundled dependency notices and include the font licenses under `build/client/`.

`npm pack` builds a local package containing the launcher and UI. It can be tried with `npx --package /absolute/path/skill-layer-0.1.0.tgz skill-layer`. This package has **not been published**; `npx skill-layer` is not a supported registry launch command yet.

The packaged launcher and generated commands have been exercised on macOS. Linux execution, Windows execution, external Safari, and screen-reader behavior remain unverified. The initial command format targets zsh/bash; PowerShell and cmd support is not claimed. The package is MIT licensed and prepared for distribution; registry publication remains a separate release step after review.

See [product decisions](PRODUCT-NOTES.md) and [the interface brief](design/README.md).
