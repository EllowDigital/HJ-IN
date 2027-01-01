<div align="center">

<img width="180" height="180" alt="Hindustan Janmat Logo" src="https://github.com/user-attachments/assets/d364fddc-423a-4cf3-9d9c-7cb599879dae" />

<h1>Hindustan Janmat</h1>

<strong>हिन्दुस्तान जनमत · Hindi and English publishing</strong>

<p>आपकी खबर। आपकी आवाज़। आपका देश।</p>

![React](https://img.shields.io/badge/React-61DAFB?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square)
![TanStack Start](https://img.shields.io/badge/TanStack%20Start-475569?style=flat-square)
![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?style=flat-square)
![Cloudinary](https://img.shields.io/badge/Cloudinary-3448C5?style=flat-square)

</div>
---

## Overview

- Hindi news with permanent article numbers, section search and geographic filters. The staged newsroom upgrade adds an independent English edition.
- Staff CMS for articles, media, editorial management and authorized SEO operations.
- External Supabase for authentication and structured records; Cloudinary for media.
- AI Gateway SEO suggestions through authorized server handlers.

Only staff-published stories appear publicly. An empty database deliberately produces empty news pages, not sample reporting.

See the [newsroom guide](docs/newsroom.md) for database versions, Cloudinary folder verification and recovery.

The [newsroom upgrade report and runbook](docs/releases/README.md) covers seven roles, linked bylines, approvals, editions, the publishing calendar, notifications and Resend. The newsroom switch in `.env.example` defaults to off. The [author photo and mail report](docs/releases/author-photos-and-email.md) explains both Authors screens, the single `RESEND_API_KEY` setting, installation, the signed Auth hook, DNS evidence and remaining live checks. Stage the SQL and application together. Later grants close the legacy write path, so do not run the scripts against an active legacy editor.

## Quick start

Use Bun and the committed `bun.lock` as the dependency source of truth.

```bash
git clone https://github.com/EllowDigital/hindustan-janmat.git
cd hindustan-janmat
git switch dev
bun install
bun run dev
```

## Developer commands

| Command                          | Purpose                                                                 |
| :------------------------------- | :---------------------------------------------------------------------- |
| `bun run test -- --maxWorkers=2` | Regression tests                                                        |
| `bun run lint`                   | Lint checks                                                             |
| `bun run typecheck`              | Type checking                                                           |
| `npm run test:newsroom`          | In-memory SQL migration and policy tests                                |
| `npm run test:build`             | Offline Netlify route and client bundle checks after a production build |
| `bun run format`                 | Format source                                                           |
| `bun run build`                  | Production build                                                        |
| `bun run preview`                | Preview build                                                           |

Lovable manages editor preview builds automatically. Review [package.json](package.json) for current scripts. The verification commands use the committed npm lockfile and include local development dependencies. Run `npm run test:build -- <build-directory>` when the Netlify build is in a separate copy. These local checks do not need production credentials. See [verification scope and pending work](docs/releases/README.md#verification).

## Architecture

| Location                                         | Responsibility                                              |
| :----------------------------------------------- | :---------------------------------------------------------- |
| `src/routes/`, `src/router.tsx`                  | Public and protected routes, framework entry points         |
| `src/components/news/`, `src/components/layout/` | Public article, search and navigation UI                    |
| `src/components/cms/`, `src/components/ui/`      | Staff workspace and shared controls                         |
| `src/data/`, `src/lib/`                          | Queries, settings, sharing and submissions                  |
| `src/lib/cms/`                                   | Validation, authorization and server-side media/SEO         |
| `src/integrations/supabase/`                     | Auth, clients and database types                            |
| `src/generated/`, `src/routeTree.gen.ts`         | Generated declarations; do not hand-edit                    |
| `src/test/`, `docs/`                             | Tests and technical guidance                                |
| `public/`, `.lovable/`                           | Static assets and platform configuration                    |
| `supabase/migrations/`                           | Historical changes; retain for audit, do not blindly replay |

## Configuration and operations

Use project Secrets for private credentials. Supabase stores media references, not media binaries. Keep credentials out of Git and documentation; use non-production services and synthetic content when testing.

| Guide                                                                        | Purpose                     |
| :--------------------------------------------------------------------------- | :-------------------------- |
| [First-admin setup](docs/first-admin-setup.md)                               | Invitation and access setup |
| [Phase 2/3 status](docs/phase-2-3-status.md)                                 | Implementation limitations  |
| [Search, analytics, SEO and media](docs/news-search-analytics-seo-status.md) | Verification status         |
| [Project structure](docs/project-structure.md)                               | Maintenance guidance        |
| [Roadmap](roadmap.md)                                                        | Remaining work              |

See the [release verification checklist](docs/releases/README.md#verification) for database replay, account tests, delivery checks and outstanding sign-off.

## Development workflow

Work on `dev` and open a pull request to `main`. Keep changes focused, document validation and protect unpublished stories, staff data and service credentials. Internal repository; confirm access and reuse rights with the maintainer.

---

<div align="center">
<sub>Developed by <a href="https://github.com/EllowDigital">EllowDigital</a></sub>
</div>
