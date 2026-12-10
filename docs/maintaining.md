# Maintaining Skill Layer

Skill Layer has two parts that never talk to each other:

- **The hosted library.** A React Router server-rendered app on Vercel, with Supabase Auth (GitHub) and Postgres.
- **The local audit.** The `skill-layer` npm package, a loopback-only Node server and a separate single-page app.

## Local setup

1. Use Node 26, the version in `.node-version`. The published CLI also supports Node 22.22+ and 24, as declared in `engines`. Its runtime dependencies are `yaml`, which the CLI uses, and `isbot`, which React Router's build requires in `dependencies` and otherwise installs itself. Everything else is a dev dependency, because the audit page and the hosted server build bundle what they use.
2. Run `npm ci`.
3. Copy `.env.example` to `.env.local` and add the development Supabase project's URL and publishable key.
4. Run `npm run dev` and open `http://127.0.0.1:5173`.

To run the audit from a checkout, run `npm run build`, then `npm start`. Pass options after `--`, for example `npm start -- --port 4189 --no-open` or `npm start -- audit`.

## Checks

Run these one after another, because they share the `dist/` and `build/` outputs.

| Command | What it verifies | Needs |
| --- | --- | --- |
| `npm run check` | Biome, route types, TypeScript, unit and hosted request tests, both builds | Nothing extra |
| `npm run test:database` | Every migration applied as a non-superuser, permissions, account isolation, account deletion, document validation, overlapping saves | Docker and `postgres:17-alpine` |
| `npm run check:package` | Installs a packed tarball and runs its launcher, terminal audit, browser audit, comparison and busy-port messages | npm registry access |

GitHub's Check workflow runs all three on Node 26, then the unit tests and package check again on Node 22.22. The package check installs with `--engine-strict`, so a dependency that raises its Node floor fails there. Vercel runs `check:build` before it serves a deployment.

## Environments

| Git branch | Vercel environment | Origin | Supabase project |
| --- | --- | --- | --- |
| `develop` | Preview | `https://skill-layer-git-develop-webdigi.vercel.app` | `skill-layer-dev` |
| `main` | Production | `https://skill-layer-five.vercel.app` | `skill-layer-prod` |
| Local | Development | `http://127.0.0.1:5173` | `skill-layer-dev` |

Vercel deploys only `main` and `develop`. Sign in only through these origins, because a deployment's generated URL is not an allowed origin. Accounts and libraries are separate between the two Supabase projects. Never point previews or local development at production.

Each Vercel environment needs four variables:

- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for that environment's Supabase project.
- `SKILL_LAYER_ORIGIN`, the exact HTTPS origin from the table, with no trailing slash. Add `<origin>/auth/callback` to the Supabase redirect allowlist.
- `GITHUB_TOKEN`, a fine-grained token with no repository permissions. Each source lookup makes three GitHub API calls, and anonymous calls are limited to 60 per hour per IP, which Vercel functions share. The token is only sent to `api.github.com`.

GitHub's OAuth callback is `https://<project-ref>.supabase.co/auth/v1/callback`. Production has its own GitHub OAuth app.

Vercel takes the Node version from `engines` and uses the newest listed line, Node 26.

## Branches

Work on `develop`, check the preview, then merge `develop` into `main` to release. A ruleset on both branches requires a pull request, one approval, resolved conversations, and passing `check` and `CLI on the oldest supported Node` jobs. It blocks force-pushes and deletion. Repository admins can bypass it. Workflows from outside contributors wait for approval.

## Database migrations

Migrations are a manual release step. Apply each new file in `supabase/migrations` in filename order, first to `skill-layer-dev`, then to `skill-layer-prod`, before releasing code that needs it. In the SQL Editor, wrap each file in `BEGIN;` and `COMMIT;`. The SQL Editor doesn't record Supabase CLI migration history, so never replay files that are already applied. As of 2026-11-30, every file is applied to both projects.

Both projects are on the free plan, which pauses a project after about a week without activity. While production is paused, sign-in and every library request fail. Resume it from the project page in the Supabase dashboard. Restoring takes a few minutes and keeps all data.

## Release

1. Run the three checks on Node 26.
2. Apply new migrations to development, verify, then apply them to production.
3. Publish the audit with `npm publish` from a clean checkout of the release commit on `develop`. `prepack` rebuilds `dist/` and `build/`. The welcome page tells visitors to run `npx skill-layer`, so publish before production deploys it.
4. Merge `develop` into `main` after its Check workflow passes. Vercel deploys `main` to production.
5. To open the library to everyone, turn off Vercel Authentication for production under Deployment Protection. Keep previews protected.

To try the package before publishing, run `npm pack` and then `npx --package /absolute/path/skill-layer-<version>.tgz skill-layer`.

## Design tooling

The interface was refined with the [impeccable](https://impeccable.style/) skills. They are not vendored. To install them for Claude Code, Codex and Cursor in your checkout:

```bash
npx impeccable install --project --providers=claude,codex,cursor --no-hooks
```
