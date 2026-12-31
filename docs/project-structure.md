# Project structure and maintenance

## Organization

Routes in `src/routes` connect page components to their loaders. Presentation lives under `src/components`. Data access and authorization stay outside the page components.

- Public pages use `components/news` and `components/layout`.
- Staff screens live under `components/cms`, grouped by feature below.
- Shared controls live in `components/ui`.
- Public reads go through `data` with explicit news helper inputs and empty defaults.
- Staff operations in `lib/cms` validate authorization in server handlers.
- Generated integrations live in `integrations/supabase` and `generated`.
- Tests live in `test`, separate from generated declarations.

The `*.functions.ts` suffix identifies server functions. The `*.server.ts` suffix identifies server-only implementation. Preserve these boundaries when moving code.

## CMS components

| Directory under `src/components/cms` | Responsibility                                                  |
| ------------------------------------ | --------------------------------------------------------------- |
| `workspace`                          | Persistent shell, dashboard and shared page controls            |
| `auth`                               | Sign-in, password recovery and opt-in first administrator setup |
| `articles`                           | Composer, rich text, classification, previews and sharing       |
| `records`                            | Record lists, quick edits, editorial management and trash       |
| `media`                              | Library, file pickers and cropping                              |
| `analytics`                          | Reports and accessible charts                                   |
| `staff`                              | Staff management and profile editing                            |
| `settings`                           | Publication settings and audit maintenance                      |

Use `src/hooks/useWorkspacePreference.ts` for enumerated view choices. Each browser stores these under the signed-in staff ID and page. The sidebar preference applies across the workspace. The media library, pickers and trash have independent layouts. Keep content, credentials and permission decisions out of display preferences.

Close a task dialog after its write succeeds. Preserve the underlying page, filters and selection context. On error, keep the form open and show the problem near the affected controls. Full-page editors stay open after saving.

## Cleanup scope

Removed unused template controls and their exclusive packages, the unused template mobile hook, and nine unreferenced sample-news image files. Existing domain features, historical database migrations, tests, operational reports, authentication storage, and error reporting are retained.

Keep the Bun lockfile for Lovable and the npm lockfile for Netlify in sync when changing dependencies. Local incremental TypeScript cache files are disposable.

Formatting excludes generated model/database declarations, historical migrations, platform metadata, and local caches. Format edited source and documentation rather than rewriting all operational history.

## Safe maintenance

1. Check both direct imports and framework-discovered entry points before deleting a file. A route, generated declaration, or configuration can be used without an ordinary import.
2. Preserve route names and paths unless an actual navigation change is requested.
3. Retain migration history; reconciling the live database requires a separate verified database task.
4. Do not remove security checks, runtime error reporting, or tests as clutter.
5. Run regression tests after dependency changes and check public pages and staff sign-in on desktop and mobile.
6. Do not treat a signed-out sign-in check as verification of authenticated editorial or media operations.
