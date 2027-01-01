# Hindustan Janmat newsroom release

## Staged newsroom upgrade

See the [implementation report, access matrix and database runbook](releases/README.md) before enabling `NEWSROOM_V2`. The guide below describes the existing release. With the upgrade enabled, Hindi and English have separate article numbers, URLs, reviews and publication dates. The language switch opens the corresponding homepage. Only explicitly published English editions appear in the English feed.

1. A Founder or Developer links each writer's author record in Authors. An external byline can exist without a staff login. Contributors open assigned drafts in Review desk.
2. In Articles, choose the edition and optional original article number before the first save. Set the category, write the story, check the byline, add source information and preview it. Saving preserves the editor. Submit for review when ready.
3. In Review desk, assign a writer, reviewer, deadline and priority. Use the monthly calendar for deadlines and releases. Independent reviewers check the facts, request changes with feedback or approve the exact version. Private notes stay with the editorial team.
4. An authorized publisher releases an approved version or schedules it. Any administrator override needs a recorded reason. Revisions of a published article stay private until released. Use a correction notice to explain material changes to readers.
5. The bell opens assignment and decision history. In My profile, choose notification preferences and enable account verification. The search control also opens staff activity for administrators. Only Developers see integration checks. A configured key does not establish that a provider is reachable.
6. Use Mailing centre to save and preview templates or campaigns. Check the [mail release guide](releases/author-photos-and-email.md) before enabling delivery. Never use production recipients during testing.

### Author photographs

In **Admin → Authors**, choose **Add author** or **New author**, or edit an existing byline. Select **Upload or choose photo**, then pick an image or upload one. Choose a square portrait with the face centred. The circular preview shows how it will appear. **Change photo** lets you confirm a replacement. Use **Remove Author photo** to detach the image. Save the record to apply the change. The original stays in Media.

Both modes use the public author's portrait for the article and profile page. A change applies to that author's historical bylines after caches refresh. Updating the staff sign-in profile does not publish its picture. In the upgraded directory a linked writer can edit their own portrait. Author assignment, staff identity and administrative permissions remain separate.

### Using the review desk

- Choose a stage, assignment scope, order, page size and level of detail. The bell can show unread notices only. The dashboard and full review desk retain their own per-account choices.
- Use the feedback field for comments and decisions. Reviewers can open **Private reviewer note** for sensitive discussions. Paging between history and revisions keeps drafts on the screen. A reservation or fact check never posts an unfinished comment.
- Use **Credits** in Authors for dated public and internal contributions. A linked writer sees only their own directory record. A profile merge keeps earlier credit identities. For byline changes after publication, save a new revision and release it through the review desk.
- Withdrawing a schedule unlocks editing. Changes clear the previous approval. A replacement publication keeps the original number and first publication date. The calendar uses India time and the scheduling control uses the browser's local time.
- Use **Change media** to review a replacement before accepting. The previous asset remains available. Enter only publishable information in credit, source and copyright fields.
- Developers can expand **System health** on the dashboard to check owner access, late releases, schedule errors, failed mail and pending media deletions. Settings indicators describe server configuration. Verify provider connectivity separately.

### Communication

Select **Mailing centre** for templates, messages, campaigns and consent records. Expand **Filter deliveries** for recipient, category, status, creation dates in India time and template ID. **Delivery health** reports configuration separately from provider data. A key being present does not prove delivery. Use the message details to view attempts, provider receipts and a timeline. Reschedule or cancel a future message before processing begins. Only the person who sent an attachment-free newsletter test can request a temporary sharing link. Never share private information.

Start from an existing template to link the next version. Open a message to preview it and follow its template history. Link previews cannot change subscription state. The message preview uses the currently published headlines.

Subscribers can request different language or category preferences by submitting the newsletter form again and confirming the email. A staff import requests confirmation. Filter subscriber records by address, language, status or an explicitly chosen category. Export covers the current page. Use **Suppression** for bounce and complaint records. Staff alerts follow the language and opt-in under **My profile**. See [delivery setup and safeguards](releases/README.md#mail-and-newsletters).

## Existing release

The publication uses Hindi content and an English staff interface. Share buttons use the current `/news/<slug>-<article_number>` address. The permanent shortcut `/n/<article_number>` remains available. Historical slugs, UUIDs and obsolete canonical slugs resolve through a published-story check. Private drafts and scheduled stories remain protected. Article numbers start at 1001 and can contain gaps. They are permanent identifiers, not a count of published stories.

## Database and recovery

The [Supabase release record](supabase-newsroom-release.md) lists the exact versioned changes. Check the target project’s applied versions before enabling this application. Keep generated types in sync. The project retains previous English rows, the original UUID relationships and compatibility columns. The public and editorial article policies restrict reads and writes to the Hindi edition. Existing settings retain the legacy address and tagline, with Hindi values available separately.

See the [newsroom controls and recovery guide](newsroom-controls-release.md) for permanent deletion, permissions, media cleanup and recovery checks.

The editor saves drafts after a Hindi title and primary category are available. Reopen the last saved draft in the same tab or find it in Articles. Updates require a matching version timestamp. The Delete action moves a saved story to Trash after confirmation. An active administrator can restore it as a draft from the Trash status filter. Verify it before publishing again. Restoring a draft does not reuse the story number for any other article. Scheduled publication runs hourly.

If an application rollback is needed, keep the new tables, identifiers and alias mappings. Check the public edition and schedule before enabling older code. Do not roll back the database by removing rows or columns. Recover a database snapshot into a separate environment for comparison before any destructive repair.

## Cloudinary assets

All signed CMS uploads pass through `authorizeUpload` and `finalizeUpload`. The server derives both the public ID prefix and signed `asset_folder` from the current date in Asia/Kolkata. Finalization compares the folder with the provider creation time to handle a transfer that spans midnight on the last day of the month. The two authenticated presets accept supported image and video formats only. Unsigned uploads and extra resource types remain disabled in the CMS.

Use dynamic folders. In the Media Library, look under `HindustanJanmat/YYYY/Month`, using the full English month name. Older public IDs can still contain the previous prefix. These identifiers are part of existing signed delivery URLs. Changing them to match the folder would break those URLs.

### Missing previews and deletion

1. In **Admin → Media**, find the filename or article number. A failed preview can mean a missing rendition, incorrect access or an unavailable original. Choose **Verify file** as an administrator. The server checks the immutable Cloudinary asset ID and the saved resource type, public ID, version and folder. A browser 404 never initiates deletion.
2. **No listed use** only describes the current search. The staged [media usage update](releases/12_media_usage.sql) includes both editions, historical article versions, profile photos, branding and mail attachments in the admin filter. On the existing schema, Verify file also checks visible historical snapshots. The database independently checks all protected references before removal. Keep records for a missing photo in a story or revision. Restore the original from an authorized backup and check its ID and signed derivatives. Do not discard revisions to unblock a deletion.
3. For an unreferenced file confirmed missing, select the trash icon and confirm. The server locks the record, checks for absence again and removes only the matching database inventory, upload association and catalog row. If the file is present again, this record-only action will refuse to destroy it. A standard deletion of an existing file requests invalidation and verifies absence.
4. If the database confirmation or Cloudinary check fails, resolve any configuration or identity warning and review **Incomplete deletions**. A retry checks provider state before requesting removal. Refresh to check the result. A missing cleanup function requires reconciliation with the recorded [newsroom controls](newsroom-controls-release.md). Never remove a database row just because a network request failed.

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
