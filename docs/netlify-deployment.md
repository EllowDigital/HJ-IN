# Hosting, discovery and maintenance

## Netlify

Build the repository root with `npm ci` and `npm run build` using the Node 22 runtime in `netlify.toml`. The Nitro Netlify preset emits `dist` and `.netlify/functions-internal/nitro.json` with a server function. Keep the standard functions directory for the scheduled newsroom worker. Prefer static assets and send unmatched routes to Nitro. A catch-all HTML fallback breaks XML, images, Auth and deep links. Lovable preview builds can select another preset. Check Netlify output in a fresh copy outside that environment before any authorized release.

Use the [configuration list](releases/README.md#configuration) and [.env.example](../.env.example). Keep secret scanning enabled. Only public project configuration belongs in Vite variables. Configure Netlify functions and the Supabase Auth hook separately. The CMS needs neither a direct database password nor a JWT signing key. Use the [staff guide](staff-auth.md) and [mail guide](releases/author-photos-and-email.md) for callback, scheduler, consent and domain checks. Keep publication and mail jobs isolated from real recipients during rehearsal.

## Search and feeds

- `/sitemap.xml` contains the public article URLs and the active edition homepages. `/news-sitemap.xml` uses the last 48 hours. `/image-sitemap.xml` links published stories with dedicated or featured photos to their public renditions. All three are listed in `public/robots.txt`.
- `/rss.xml` and `/rss.xml?lang=en` publish up to 50 entries in one language. English remains empty before the edition release. Permanent story numbers supply stable RSS identifiers.
- `src/data/feeds.server.ts` generates each response at request time using the anonymous Supabase client, active sections, release date and edition visibility. Publishing, corrections, scheduled releases, withdrawals and deletions appear on the next read. There is no mutable sitemap cache or second publishing job to keep in sync. Never serve stale static copies from the CDN.
- Above 500 records a sitemap becomes an index. Each child at `?part=N` uses a bounded database range with deterministic ordering. A database error returns 503. Check the API row cap is at least 500. The News window uses the original publication date. Other maps use the latest valid modification date. Links with an external editorial canonical are excluded from the local article maps.
- Run `npm run seo:generate` with a review project's `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and matching `NEWSROOM_V2` exported in the process. It uses the same generator, validates XML and writes review copies under `.output/sitemaps`. Child files use numeric suffixes. The index links to the actual hosted routes. The exporter replaces current files and cleans obsolete numbered parts after success. Do not copy these snapshots into `public`.
- Section and search results use indexed story text, article numbers, region and language filters. A filtered query runs before pagination. Search queries have noindex metadata. Submitted searches increment aggregate counters without saving search phrases. AI SEO suggestions use the authorized gateway, consume credits and require a deliberate language-specific Apply and Save. Do not include confidential source material.

## Article sharing

New shares go directly to `/news/<slug>-<number>`. Older number, UUID and slug links resolve through published-record checks. The story head supplies canonical, language alternates, Open Graph, Twitter Card, NewsArticle and breadcrumb metadata. The homepage provides Organization and WebSite data. Author pages use Person data.

`/share/<number>.jpg?v=<modified>` accepts only a number, checks anonymous visibility and signs a 1200 × 630 JPEG transformation for the matching Cloudinary image. A missing social image falls back to the cover, then the local branded card. There is no arbitrary URL input or public access to originals. A missing story returns 404. A failed database lookup returns 503. The version hint changes on revision and never authorizes a read.

## Release checks

1. Run the verification commands in the [release report](releases/README.md#verification). Check a production build with `npm run test:build -- <build-directory>`. The harness blocks external fetches, requests the built SSR pages with five crawler identities and tests XML expansion and contraction.
2. On an authorized staging site, check direct article URLs, outdated aliases, inactive sections, missing translations, withdrawn images, RSS, child sitemaps, staff sign-in and callback routes. Confirm valid JPEG bytes from an unauthenticated client. Verify a published story's title, image, locale and URL using actual platform preview tools and private test shares. Clear platform caches for corrected previews where supported.
3. Check Core Web Vitals and server timings on representative mobile connections. Test the hourly database job and inspect scheduled mail independently. Compare the current article numbers and account owners to the pre-release inventory. Follow [activation and recovery](releases/README.md#activation-and-recovery) for rollback.

The old Google Tag Manager guide described an installation that the current root no longer mounts. The path-only helper in `src/lib/gtm.ts` has tests but does not load a container. The former container reference was `GTM-PFNQ8RV5`. If explicitly reactivated, verify consent, one event per public navigation and exclusion of query strings, fragments, private CMS paths and Auth callbacks before enabling tags.
