<div align="center">

  <img width="120" height="120" alt="Hindustan Janmat" src="public/web-app-manifest-512x512.png">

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

In the [article editor](docs/newsroom.md#writing-and-classifying-a-story), use **Details** for the primary category and **Coverage** for more categories, locations and Hindi, English or mixed tags. A tag like `SBI डेटा लीक` suggests `sbi-data-leak`. Public tag archives stay in the selected edition. [Database step 15](docs/releases/15_editor_taxonomy.sql) adds category ordering, duplicate protections, revision safeguards and the upgraded editor creation policy. It needs managed review and installation. No additional environment variable is required.

The [reader and sharing guide](docs/newsroom.md#reader-recommendations-and-sharing) covers related stories, platform icons and publication profile links. Signed-in staff can check the panel version, release date and developer credit at `/admin/about`.

The Media Library reuses saved checks for unchanged images and videos. Administrators can run **Verify All Media** for a fresh check. Shared results and image replacement require the managed database updates described in the [newsroom guide](docs/newsroom.md). The guide also covers Cloudinary folders, deletion safeguards and recovery.

The [newsroom upgrade report and runbook](docs/releases/README.md) covers seven roles, linked bylines, approvals, editions, the publishing calendar, notifications and Resend. The newsroom switch in `.env.example` defaults to off. The [author photo and mail report](docs/releases/author-photos-and-email.md) explains both Authors screens, the single `RESEND_API_KEY` setting, installation, the signed Auth hook, DNS evidence and remaining live checks. Stage the SQL and application together. Later grants close the legacy write path, so do not run the scripts against an active legacy editor.

## Quick start

Use the project root and Node 22.18 or later in the Node 22 line for parity with Netlify. Supply development values from [.env.example](.env.example) through local secrets. Use the committed npm lockfile for Netlify and keep the Bun lockfile in sync for Lovable.

```sh
npm ci
npm run dev
```

## Developer commands

| Command                          | Purpose                                                                     |
| :------------------------------- | :-------------------------------------------------------------------------- |
| `npm run test -- --maxWorkers=2` | Regression tests                                                            |
| `npm run lint`                   | Lint checks                                                                 |
| `npm run typecheck`              | Type checking                                                               |
| `npm run test:newsroom`          | In-memory SQL migration and policy tests                                    |
| `npm run seo:generate`           | Regenerate XML review copies from the configured anonymous publication view |
| `npm run test:build`             | Offline Netlify route and client bundle checks after a production build     |
| `npm run format`                 | Format source                                                               |
| `npm run build`                  | Production build                                                            |
| `npm run preview`                | Preview build                                                               |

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

| Guide                                                                                                           | Use it for                                                                              |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [Newsroom](docs/newsroom.md)                                                                                    | Editing, credits, author photos, Cloudinary verification, missing files and restoration |
| [Staff and Auth](docs/staff-auth.md)                                                                            | First setup, invitations, account protection, password reset and MFA                    |
| [Hosting and search](docs/netlify-deployment.md)                                                                | Netlify, routes, social images, XML generation, SEO and maintenance                     |
| [Newsroom release](docs/releases/README.md)                                                                     | Role matrix, SQL order, audit, tests, pending work and recovery                         |
| [Email and photographs](docs/releases/author-photos-and-email.md)                                               | Provider setup, delivery checks, templates and photo workflows                          |
| [Database baseline](docs/supabase-newsroom-release.md) and [access controls](docs/newsroom-controls-release.md) | Recorded SQL used by the isolated database rehearsal                                    |

Public URLs use `/news/<slug>-<number>`. The short and historical paths remain valid. The public server reads only published records with anonymous Supabase access. XML routes regenerate from those records on demand. Never deploy a static sitemap snapshot or a catch-all SPA rewrite over the server.

## Development workflow

Keep local edits separate from release operations. Changes on a connected branch can trigger hosting and Lovable synchronization. Leave commits, pushes and deployment to the maintainer unless explicitly requested.

TanStack Start discovers files in `src/routes`. Keep the root outlet and authenticated layout mounted. Use `*.functions.ts` for validated server handlers and `*.server.ts` for private implementation. Run Vite to regenerate route types. Preserve generated integrations, historical SQL, operational records, diagnostics and security tests.

Keep filters in the URL before pagination. Scope display preferences to the signed-in account and screen. Preserve a form on failed writes and close dialogs only after successful saves. Recheck phone and desktop layouts after navigation changes.

---

<div align="center">
<sub>Developed by <a href="https://github.com/EllowDigital">EllowDigital</a></sub>
</div>
