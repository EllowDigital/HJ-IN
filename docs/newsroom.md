# Hindustan Janmat newsroom release

## Staged newsroom upgrade

See the [implementation report, access matrix and database runbook](releases/README.md) before enabling `NEWSROOM_V2`. The guide below describes the existing release. With the upgrade enabled, Hindi and English have separate article numbers, URLs, reviews and publication dates. The language switch opens the corresponding homepage. Only explicitly published English editions appear in the English feed.

1. A Founder or Developer links each writer's author record in Authors. An external byline can exist without a staff login. Contributors open assigned drafts in Review desk.
2. In Articles, choose the edition and optional original article number before the first save. Set the category, write the story, check the byline, add source information and preview it. Saving preserves the editor. Submit for review when ready.
3. In Review desk, assign a writer, reviewer, deadline and priority. Use the monthly calendar for deadlines and releases. Independent reviewers check the facts, request changes with feedback or approve the exact version. Private notes stay with the editorial team.
4. An authorized publisher releases an approved version or schedules it. Any administrator override needs a recorded reason. Revisions of a published article stay private until released. Use a correction notice to explain material changes to readers.
5. The bell opens assignment and decision history. In My profile, choose notification preferences and enable account verification. The search control also opens staff activity for administrators. Only Developers see integration checks. A configured key does not establish that a provider is reachable.
6. Use Mailing centre to save and preview templates or campaigns. Check the [mail release guide](releases/author-photos-and-email.md) before enabling delivery. Never use production recipients during testing.

### Writing and classifying a story

1. In **Articles**, create a draft or choose **Duplicate** to start a separate copy. Check the byline and the edition. A duplicate gets its own number on first save. The original story keeps its number, URL and first publication date.
2. In **Settings → Details**, select the required primary category. Editors, managing editors and administrators can create one from the list. Supply a Hindi name, review the suggested Roman slug and optionally choose a parent, description and display order. An active category is selected immediately. An inactive one stays in management until activated.
3. In **Coverage**, pick up to 20 additional categories and set the reporting locations. For tags, select a suggestion or enter a Hindi, English or mixed name and press Enter, comma or **Add**. You can paste a comma-separated list. Use the remove control on a chip to detach it from this draft. A story can have 50 tags. Writers without creation rights can choose existing names. Saving a new category or tag adds it to the shared list immediately, even if you later discard the story.
4. **Media** holds cover details and video. **SEO** includes the URL slug, search preview, focus keyword and social image. Review any suggestions before applying them. Web links in the story use HTTPS. A pasted email or phone number remains visible as text.
5. Once the title, slug and category are ready, eligible drafts autosave after 2.5 seconds without edits. Check the save indicator before leaving. **Retry save** retries a failed draft. If a version has changed, compare your edits with the latest version before saving. Finish adding any pending tag before submitting. Use **Preview** and then the permitted review or publishing action. Autosave cannot release or schedule the story.

In **Categories** and **Tags**, search for a name or slug and use the article count to inspect linked stories. Use alphabetical or most-used sorting. To move a category, clear the search, choose manual order and move it within the current page. Use the display-order field for changes across pages. A newer edit invalidates a stale move. Prefer deactivation when a label has history. Removing a label from the current story leaves older versions intact. The upgraded newsroom reserves management of existing labels for administrators.

Keep abbreviations such as **SBI** in their usual spelling. New tag suggestions use conventional English terms for common newsroom topics and Roman transliteration for other Hindi words. For example, **SBI डेटा लीक** suggests `sbi-data-leak` and **साइबर सुरक्षा** suggests `cyber-security`. Check the proposed slug before saving. Existing tag URLs stay unchanged unless edited. Category names still require Hindi.

The article list retains filters in its URL, including tag, section, primary author, featured or breaking status, location and dates. Dashboard counts reflect accessible assignments, and **Published today** uses India time. Public tag links use `/tag/<slug>`. Readers can filter search by any active tag in either edition. Only a story published in the selected language belongs in the results.

See [the managed release instructions](releases/README.md#editor-categories-and-tags) for database prerequisites. The application and local verification scripts do not install changes in Supabase.

### Reader recommendations and sharing

The reader page gives priority to the newsroom’s ordered related links. Next come matches on active topics, shared categories, parent sections and local coverage. City and district matching considers the state and country when available. If the homepage contains only part of the edition, the page can fetch one extra page of topic or section results. All recommendations come from published stories in the same edition. A story appears at most once across the lists.

Wide screens put recommendations beside the article. On mobile, the story comes first. Section pages use the full width below the lead stories. **Most read** requires recorded views. **Latest stories** can appear when views are unavailable.

Article sharing offers WhatsApp, Facebook, X, Telegram and LinkedIn, plus copy and the device share menu when supported. The controls use the public news URL even on a preview host. In **Settings**, enter the publication’s HTTPS profile addresses to display the corresponding footer icons. Instagram and YouTube are supported there too. Leave absent accounts empty. Authors’ public profile links use the same icon rules.

Signed-in staff can open **About** at `/admin/about`. The panel reads its version from `package.json`, credits EllowDigital and shows **1 January 2026** as the specified release date. The displayed date is maintained separately from build and publication times.

### Author photographs

In **Admin → Authors**, choose **Add author** or **New author**, or edit an existing byline. Select **Upload or choose photo**, then pick an image or upload one. Choose a square portrait with the face centred. The circular preview shows how it will appear. **Change photo** lets you confirm a replacement. Use **Remove Author photo** to detach the image. Save the record to apply the change. The original stays in Media.

Both modes use the public author's portrait for the article and profile page. A change applies to that author's historical bylines after caches refresh. Updating the staff sign-in profile does not publish its picture. In the upgraded directory a linked writer can edit their own portrait. Author assignment, staff identity and administrative permissions remain separate.

### Using the review desk

- Choose a stage, assignment scope, order, page size and level of detail. The bell can show unread notices only. The dashboard and full review desk retain their own per-account choices.
- Use the feedback field for comments and decisions. Reviewers can open **Private reviewer note** for sensitive discussions. Paging between history and revisions keeps drafts on the screen. A reservation or fact check never posts an unfinished comment.
- Use **Credits** in Authors for dated public and internal contributions. A linked writer sees only their own directory record. A profile merge keeps earlier credit identities. For byline changes after publication, save a new revision and release it through the review desk.
- Withdrawing a schedule unlocks editing. Changes clear the previous approval. A replacement publication keeps the original number and first publication date. The calendar uses India time and the scheduling control uses the browser's local time.
- Use **Change media** in an editor to select another file for just that field. The previous asset remains available. Use **Replace image** in the library only when every use should change. Enter only publishable information in credit, source and copyright fields.
- Developers can expand **System health** on the dashboard to check owner access, late releases, schedule errors, failed mail and pending media deletions. Settings indicators describe server configuration. Verify provider connectivity separately.

### Communication

Select **Mailing centre** for templates, messages, campaigns and consent records. Expand **Filter deliveries** for recipient, category, status, creation dates in India time and template ID. **Delivery health** reports configuration separately from provider data. A key being present does not prove delivery. Use the message details to view attempts, provider receipts and a timeline. Reschedule or cancel a future message before processing begins. Only the person who sent an attachment-free newsletter test can request a temporary sharing link. Never share private information.

Start from an existing template to link the next version. Open a message to preview it and follow its template history. Link previews cannot change subscription state. The message preview uses the currently published headlines.

Subscribers can request different language or category preferences by submitting the newsletter form again and confirming the email. A staff import requests confirmation. Filter subscriber records by address, language, status or an explicitly chosen category. **Export this page** downloads the visible rows. For multiple pages, **Export all matches** asks for confirmation and shows progress. Cancelling discards the partial file. If the result count changes, refresh the list before retrying. Keep exported contact data private. A CSV includes the selected subscription statuses and does not confer mailing consent. Use **Suppression** for bounce and complaint records. Staff alerts follow the language and opt-in under **My profile**. See [delivery setup and safeguards](releases/README.md#mail-and-newsletters).

## Existing release

The publication uses Hindi content and an English staff interface. Share buttons use the current `/news/<slug>-<article_number>` address. The permanent shortcut `/n/<article_number>` remains available. Historical slugs, UUIDs and obsolete canonical slugs resolve through a published-story check. Private drafts and scheduled stories remain protected. Article numbers start at 1001 and can contain gaps. They are permanent identifiers, not a count of published stories.

## Database and recovery

The [Supabase release record](supabase-newsroom-release.md) lists the exact versioned changes. Check the target project’s applied versions before enabling this application. Keep generated types in sync. The project retains previous English rows, the original UUID relationships and compatibility columns. The public and editorial article policies restrict reads and writes to the Hindi edition. Existing settings retain the legacy address and tagline, with Hindi values available separately.

See the [newsroom controls and recovery guide](newsroom-controls-release.md) for permanent deletion, permissions, media cleanup and recovery checks.

The editor saves drafts after a Hindi title and primary category are available. Reopen the last saved draft in the same tab or find it in Articles. Updates require a matching version timestamp. The Delete action moves a saved story to Trash after confirmation. An active administrator can restore it as a draft from the Trash status filter. Verify it before publishing again. Restoring a draft does not reuse the story number for any other article. Scheduled publication runs hourly.

If an application rollback is needed, keep the new tables, identifiers and alias mappings. Check the public edition and schedule before enabling older code. Do not roll back the database by removing rows or columns. Recover a database snapshot into a separate environment for comparison before any destructive repair.

## Cloudinary assets

New signed CMS uploads pass through `authorizeUpload` and `finalizeUpload`. The server derives both the public ID prefix and signed `asset_folder` from the current date in Asia/Kolkata. Finalization compares the folder with the provider creation time to handle a transfer that spans midnight on the last day of the month. The two authenticated presets accept supported image and video formats only. Unsigned uploads and extra resource types remain disabled in the CMS.

Use dynamic folders. In the Media Library, look under `HindustanJanmat/YYYY/Month`, using the full English month name. Older public IDs can still contain the previous prefix. These identifiers are part of existing signed delivery URLs. Changing them to match the folder would break those URLs.

### Missing previews and deletion

Open **Admin → Media** to load saved results for every ready image and video, regardless of the current page, search or filters. The server reads 100 records per page. Only new or unverified versions need a Cloudinary check, in groups of up to ten. A confirmed upload or replacement already has a provider receipt. Search, view changes and small media pickers do not start another scan.

A green **Verified** result does not expire. A confirmed missing file also keeps its result. Only an administrator choosing **Verify All Media** requests another check of those same versions. A new version or changed provider identity is a different file for verification purposes. An initial failed check can retry automatically after five minutes on the next library visit. If a manual check fails for a previously verified version, the result stays red until the next manual check or a confirmed replacement.

The progress panel shows saved results and new checks alongside verified, missing, failed and unchecked counts. Expand **Review files needing attention** and choose **Show in library**. A second session skips work already in progress. Refresh to load the completed results. If Cloudinary throttles requests, wait for quota to recover before using the manual button.

The [managed verification update](releases/14_media_verification.sql) saves outcomes in Supabase and reserves work across users and servers. Without that update, a browser stores display results for the current project, staff account and access level. A fresh browser or cleared storage may require another initial check. Neither browser cache nor a cached provider result authorizes deletion or overwriting.

| Indicator                      | Meaning and action                                                                                                                                                |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Green · Verified               | The Cloudinary identity and stored version match. A broken thumbnail alone may mean a delivery or rendition problem.                                              |
| Red · Missing in Cloudinary    | The authenticated lookups cannot find the immutable asset or the public ID. Restore a referenced image or remove an unreferenced record.                          |
| Red · Verification failed      | The provider was unavailable, access failed or metadata differs. Check configuration and run verification again. The UI blocks ordinary deletion and replacement. |
| Grey · Checking or not checked | No definitive result yet. A rate limit pauses the scan. Wait for the provider quota to recover and retry.                                                         |

- **Delete record** checks both identities again and removes only the matching, unreferenced database entry, catalog row and upload association. It sends no Cloudinary delete request. **Delete file** also removes an available original. The confirmation lists both kinds separately.
- **No listed use** describes the current search. The [usage check](releases/12_media_usage.sql) includes both editions, saved revisions, avatars, branding and mail attachments. The server also checks visible historical snapshots for missing assets on older workspaces. The final database guard remains authoritative.
- An image used by any current article or saved revision is protected from ordinary deletion. Use **Restore image** to repair a missing original. A previously removed record kept solely for revision history stays outside the active library and the retry queue. Review other interrupted removals under **Incomplete deletions**. If cleanup functions are absent, reconcile the [newsroom controls](newsroom-controls-release.md).

### Replacing and restoring images

Administrators can open **Replace image** for an available image or **Restore image** for a missing image. Choose a JPEG, PNG, WebP or AVIF up to 4 MiB, review the preview and confirm that the change applies everywhere. The smaller replacement limit leaves room for buffered server uploads. Ordinary uploads retain their existing limits.

The authenticated server derives the target from Supabase and signs the operation. The old format, catalog filename, original filename, credits, public ID, Supabase UUID and existing relationships remain intact. The library stores the new version, dimensions, byte count, URL and content hash. Delivery uses a versioned URL and the server requests CDN invalidation. Previously cached renditions may take time to update. A missing image is recreated with overwrite disabled. Cloudinary assigns a new internal asset ID on recreation. Replacing an existing image requires the original asset ID to match. Never use a public ID occupied by another asset.

The standalone [managed media update](releases/13_media_replacement.sql) depends on the historical newsroom schema and controls. It can also follow the V2 release sequence. It awaits review and installation. Until installed, the library still verifies files and retains legacy cleanup. Replacement is unavailable. Keep the signed presets non-overwriting for normal uploads. Enable retention of existing Cloudinary tags and metadata in the provider settings and verify that the replacement marker is returned by the authenticated resource lookup.

A private reservation prevents overlapping changes or deletion during an upload. If a response is lost, verify again and choose **Resume replacement** with the identical file after 90 seconds. The server checks the stored fingerprint and operation marker before deciding whether to sync the existing receipt or retry the transfer. If the version or marker is unexpected, reconcile the provider and database in staging. Never remove a reservation blindly.

Use JPEG, PNG, WebP or AVIF images up to 10 MB and MP4, WebM or MOV video up to 50 MB and 120 seconds. Configure signed-only authenticated presets with overwrite disabled and the exact guards in [media.ts](../src/lib/cms/media.ts). Protect private originals. A previously shared signed rendition can remain accessible outside the site.

### Audit and reconciliation

Run the maintenance command on a trusted server with Node 22.18 or later and the installed project dependencies. Supply `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `SUPABASE_URL` and `SERVICE_ROLE_KEY` from server secrets. The command also accepts `SUPABASE_SERVICE_ROLE_KEY` for the service role. Never set private credentials in browser variables.

1. Run `node scripts/organize-cloudinary.mjs` for a read-only inventory.
2. Review the project matches and failures. Resolve identity conflicts before applying changes.
3. Run `node scripts/organize-cloudinary.mjs --apply` to reconcile verified records.
4. Repeat the read-only command. Expect zero wrong folders, database discrepancies and failures.

The command scans all resource types and delivery modes before making any updates. The shared cloud also holds unrelated work. Ownership is determined by the Supabase provider ID or the exact old or current project namespace. The command updates only the asset folder by immutable Cloudinary ID. It rechecks the delivery identity, provider metadata and existing derived assets before synchronizing the matching Supabase media and request rows. It neither reuploads nor destroys originals. Each failure is logged by ID and returns a nonzero exit status. If interrupted, rerun the audit and apply only outstanding changes. An upload made through an older deployment or directly in the provider console may need this reconciliation.

### Verification on 30 December 2026

The initial inventory contained 1,454 assets in the shared environment. All 15 active Hindustan Janmat images were created in December 2026. The post-move scan found all 15 in `HindustanJanmat/2026/December` and none outside. All 106 previously listed derived assets were retained. All 15 upload requests and 22 application references were checked. No unrelated assets or historical deletion records were moved.

That earlier check loaded all 24 homepage placements and both tested article images. Repeat the inventory and signed delivery checks on the target environment after an authorized release. Direct console uploads are outside the application's control.
