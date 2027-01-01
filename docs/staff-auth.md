# Staff access and recovery

The application uses Supabase Auth, trusted role assignments and active profiles. Public staff signup is disabled. Preserve the [role matrix](releases/README.md#access-and-attribution), the last active Super Admin and the original Developer UUID. Never infer ownership from an email address or editable metadata.

## First installation

Setup is off by default and has no login-page link. The recorded installation completed its original invitation and bootstrap. Keep `ENABLE_FIRST_ADMIN_SETUP=false` on that project. Never repeat setup to recover a password.

For a new, empty installation only, configure the owner address in `FIRST_ADMIN_EMAIL` and enable setup temporarily in server secrets. Check the approved Auth origin, email provider and callback first. Send the invitation at `/admin/setup`, disable the flag and complete password selection privately. The serialized service-only reservation expires after ten minutes. An existing role, even inactive, or a completed bootstrap closes setup. The activation routine verifies the invited user without giving clients Auth table access. If the invitation succeeds and activation fails, inspect the inactive identity and claim before retrying. Never delete or demote the original Developer to repeat onboarding.

## Staff and invitations

Admin can manage ordinary staff. Only Super Admin can appoint administrators. Nobody changes their own role. The staged release adds managing editors, senior journalists and contributors, clears custom editorial grants when a role changes, and protects ownership at the database boundary. Check seat counts, suspension and audit history in [newsroom controls](newsroom-controls-release.md).

Invitations use Supabase Auth. For registration confirmations, invitations, email changes, verification and security notifications through Resend, configure and test the signed [Send Email Hook](releases/author-photos-and-email.md#release-procedure). It requires a separate Vault signing credential and its own runtime secret. An invitation can succeed before staff activation. Inspect any partial-setup warning before sending again. A staff account can have an author portrait distinct from its private account photo.

## Password recovery

Both Forgot password and the administrator's Staff action submit a server request. The latter also checks the administrator, target role, protected owner and target UUID. The handler verifies active staff membership, obtains a recovery link through Supabase Admin `generateLink`, checks the returned user and action, and submits a bilingual branded message through Resend. The browser receives no hash, provider ID or password. A missing key prevents sending. There is no fallback to Supabase's default sender for these two actions.

The server uses the existing low-volume service-only request buckets with separate hourly address and recipient hashes. These approximate limits share capacity with contact submissions and can collide. Self-service uses a neutral response to avoid revealing staff membership. Check server errors and the Resend dashboard for actual acceptance and delivery. A transient error gets one retry with the same verification link and idempotency key. A second request can invalidate an earlier link. Use the most recent email.

1. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `SERVICE_ROLE_KEY` for the same project. Set `RESEND_API_KEY` on the server and verify the sender in `supabase/functions/_shared/senders.ts`. The CMS recovery path works independently of `NEWSROOM_V2`. Verify that trusted client IP headers reach the application at the edge.
2. Enable email/password authentication. Configure the production site as `https://hindustanjanmat.com` and allow the exact `https://hindustanjanmat.com/admin/reset-password` address. The app's recovery and staff invitation destination is fixed server-side. Never send links from a staging project to a production callback. Use an isolated origin mapping for end-to-end staging. Set OTP expiry in Auth and require provider-side password and session checks. Review click tracking and automated link scanners for one-time messages.
3. Test an approved inbox, a wrong identity, rejection, expiration and link reuse. Verify a fresh browser and a browser already signed in to a different account. Supabase validates callback secrets. A bare `type=recovery` cannot replace that validation. The page clears callback parameters, checks the user, prompts enrolled users for a second factor and requires matching passwords of at least twelve characters. An ordinary session collects the current password. The browser marker records intent only. CMS access is rechecked after update.
4. Verify independent Auth-generated events through the signed hook. Direct Auth requests outside the CMS are controlled by hosted Supabase configuration. Confirm real receipt, SPF, DKIM, DMARC, link handling, revocation and bounce events before launch.
