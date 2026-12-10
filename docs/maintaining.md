# Maintaining Skill Layer

Skill Layer has two parts that never talk to each other:

- **The hosted library.** A React Router server-rendered app on Vercel, with Supabase Auth (GitHub) and Postgres.
- **The local audit.** The `skill-layer` npm package, a loopback-only Node server and a separate single-page app.

## Local setup

1. Use Node 26, the version in `.node-version`. The published CLI also supports Node 22.22+ and 24, as declared in `engines`. The 22 floor follows React Router, the highest floor among the runtime dependencies.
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
5. To open the library to everyone, follow step 5 of [Custom domain](#custom-domain). Keep previews protected.

To try the package before publishing, run `npm pack` and then `npx --package /absolute/path/skill-layer-<version>.tgz skill-layer`.

## Custom domain

The app trusts exactly one origin, `SKILL_LAYER_ORIGIN`. Every other host gets HTTP 400, sign-in redirects only to that origin, and the welcome page and link previews show its host. Moving production to a new domain:

1. In Vercel, add the domain to the project for Production and finish its DNS verification.
2. In the production Supabase project, under Authentication → URL Configuration, add `https://<domain>/auth/callback` to Redirect URLs. Keep the old callback until step 6.
3. In Vercel, set `SKILL_LAYER_ORIGIN` for Production to `https://<domain>`, with no trailing slash, and redeploy production. Environment variable changes apply only to new deployments. From here until step 4 the old host answers 400.
4. In Vercel, under Domains, set `skill-layer-five.vercel.app` to redirect to `<domain>` with status 308. Browsers keep the `#collection=` fragment across the redirect, so shared links keep working.
5. Under Deployment Protection, change Vercel Authentication from All Deployments to Standard Protection. Production custom domains become public; previews and generated deployment URLs stay protected.
6. In Supabase, set Site URL to `https://<domain>` and remove the `skill-layer-five.vercel.app` callback from Redirect URLs. Redirect URLs must be exact, with no `*` wildcard.
7. In the production GitHub OAuth app, set the homepage URL to `https://<domain>`. The authorization callback stays `https://<project-ref>.supabase.co/auth/v1/callback`.
8. Replace the old URL in `README.md` and in the environments table above.

Then check the move:

1. In a private window, open `https://skill-layer-five.vercel.app/#collection=test` and confirm the address bar shows `https://<domain>/#collection=test`. If Vercel's login page appears instead, protection runs before the redirect. Links shared before launch then stop working, which only affects people who could already pass Vercel Authentication.
2. Sign in on the new domain and confirm the library loads.
3. Share a collection and open the link in a private window.

Session cookies belong to one host, so everyone signs in once more on the new domain. Libraries are unaffected, because they belong to the GitHub account.

## Design tooling

The interface was refined with the [impeccable](https://impeccable.style/) skills. They are not vendored. To install them for Claude Code, Codex and Cursor in your checkout:

```bash
npx impeccable install --project --providers=claude,codex,cursor --no-hooks
```
