// Standalone in-memory PostgreSQL test. Never reads an environment file or connects to a live DB.
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { readFileSync, readdirSync } from "node:fs";
const db = new PGlite({ extensions: { pg_trgm } });
const read = (p) => readFileSync(p, "utf8").replaceAll("\r", "");
async function run(label, sql, rollback = false) {
  try {
    await db.exec("begin;\n" + sql + (rollback ? "\nrollback;" : "\ncommit;"));
  } catch (e) {
    console.error(
      label,
      e.message,
      e.where,
      e.detail,
      sql.slice(Math.max(0, Number(e.position) - 70), Number(e.position) + 130),
    );
    process.exit(1);
  }
}
await run(
  "auth fixture",
  `
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema extensions;create schema cron;
grant usage on schema auth,extensions to anon,authenticated,service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
create table auth.users(id uuid primary key,email text,invited_at timestamptz,email_confirmed_at timestamptz,last_sign_in_at timestamptz);
create table auth.mfa_factors(user_id uuid,status text);
create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('hj.fixture.aal',true))$$;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function public.rls_auto_enable() returns event_trigger language plpgsql as $$begin return;end$$;
create table cron.job(jobname text,jobid int,schedule text, command text,active boolean);
create function cron.alter_job(integer,active boolean) returns void language sql as $$select$$;
`,
);
for (const name of readdirSync("supabase/migrations").sort()) {
  if (name.startsWith("20261111") || name.startsWith("20261116090050")) continue;
  await run(name, read("supabase/migrations/" + name));
  if (name.startsWith("20261112"))
    await run("historical grants", read("scripts/fixtures/november-grants.sql"));
}
for (const doc of ["supabase-newsroom-release", "newsroom-controls-release"]) {
  const blocks = read("docs/" + doc + ".md")
    .split("```sql\n")
    .slice(doc === "newsroom-controls-release" ? 2 : 1);
  for (const [i, block] of blocks.entries()) await run(doc + i, block.split("```")[0]);
}
await run("Legacy media cleanup", read("scripts/fixtures/media.sql"), true);
await run(
  "Standalone image changes with legacy controls",
  read("docs/releases/13_media_replacement.sql") +
    "\n" +
    read("scripts/fixtures/image-replacement.sql"),
  true,
);
await run(
  "Standalone verification ledger",
  read("docs/releases/14_media_verification.sql") +
    "\n" +
    read("scripts/fixtures/media-verification.sql"),
  true,
);
console.log("Baseline, legacy cleanup, standalone verification and image replacement passed");
await run(
  "Standalone editor taxonomy",
  read("docs/releases/15_editor_taxonomy.sql") +
    "\n" +
    read("scripts/fixtures/editor-taxonomy.sql"),
  true,
);
const releases = readdirSync("docs/releases")
  .filter((f) => f.endsWith(".sql"))
  .sort();
if (
  releases.length < 15 ||
  releases.some((name, i) => !name.startsWith(String(i + 1).padStart(2, "0") + "_"))
)
  throw new Error("Missing or out-of-order newsroom release file.");
for (const file of releases) {
  await run(file, read("docs/releases/" + file));
  console.log(file, "OK");
}
await run("Newsroom media cleanup", read("scripts/fixtures/media.sql"), true);
await run(
  "Image replacement and orphan recovery",
  read("scripts/fixtures/image-replacement.sql"),
  true,
);
await run("Shared media verification", read("scripts/fixtures/media-verification.sql"), true);
console.log("Media verification, concurrent claims, replacement, retry and orphan checks passed.");
await run("Upgraded editor taxonomy", read("scripts/fixtures/editor-taxonomy.sql"), true);
console.log("Standalone and upgraded category and tag checks passed.");
await run("verification", read("scripts/fixtures/newsroom.sql"));
await run("mail verification", read("scripts/fixtures/mail.sql"));
console.log("Editorial workflow, delivery and consent checks passed.");
await db.close();
