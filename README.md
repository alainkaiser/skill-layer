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

Generated commands use POSIX shell quoting and line continuations (for example zsh, bash, or Git Bash). They are not PowerShell/cmd syntax. No installation command is executed by the app or its verification suite.

## Development and packaging

After the initial build, `npm run dev` starts the local API and the React Router development server at `http://127.0.0.1:5173`. Both use the same library location by default. Set `SKILL_LAYER_DATA_DIR` to a temporary directory for experiments. Stop another Skill Layer server using that library first.

`npm run check` runs Biome, route type generation, TypeScript, server/command tests, and the production UI build. `npm run fix` applies formatting and safe lint fixes.

The app uses React, React Router SPA framework mode, Tailwind CSS, Base UI, and Lucide. Webdigi's navy and self-hosted Geist carry through the compact interface. A Node server owns local persistence and read-only source resolution.

`npm pack` builds a local package containing the launcher and UI. It can be tried with `npx --package /absolute/path/skill-layer-0.1.0.tgz skill-layer`. This package has **not been published**; `npx skill-layer` is not a supported registry launch command yet.

See [product decisions](PRODUCT-NOTES.md) and [the interface brief](design/README.md).
