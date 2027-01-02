import { useState } from "react";
import type { MediaScan } from "./useMediaVerification";
import {
  CloudCheck,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CloudOff,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MediaHealth } from "@/lib/cms/media";

export function VerificationPanel({
  scan,
  admin,
  busy,
  run,
  locate,
}: {
  locate: (name: string) => void;
  scan: MediaScan;
  admin: boolean;
  busy: boolean;
  run: () => void;
}) {
  const [limit, setLimit] = useState(20);
  const issues = scan.running
    ? []
    : Array.from(scan.results.values()).filter(
        (item) => item.filename && (item.pending || item.status !== "present"),
      );
  const left = Math.max(0, scan.total - scan.done);
  return (
    <section className="media-health cms-panel" aria-label="Cloudinary verification">
      <div className="media-health-head">
        <div>
          <h2>
            <CloudCheck aria-hidden size={18} /> Cloudinary verification
          </h2>
          <div className="media-counts" aria-live="polite" aria-atomic>
            <span>
              {scan.running ? "Reviewing " : "Files "}
              {scan.done} of {scan.total}
            </span>
            <span data-health="present">{scan.present} verified</span>
            {!!scan.reused && (
              <span>
                {scan.reused} saved · {scan.done - scan.reused} checked now
              </span>
            )}
            <span data-health="missing">{scan.missing} missing</span>
            <span data-health="failed">{scan.failed} failed</span>
            {!scan.running && left > 0 && <span>{left} unchecked</span>}
          </div>
        </div>
        {admin && (
          <Button type="button" variant="outline" disabled={busy || scan.running} onClick={run}>
            <RefreshCw className={scan.running ? "motion-safe:animate-spin" : ""} aria-hidden />{" "}
            Verify All Media
          </Button>
        )}
      </div>
      {!!issues.length && (
        <details className="media-issues text-sm">
          <summary className="cursor-pointer font-semibold">
            Review {issues.length} {issues.length === 1 ? "file" : "files"} needing attention
          </summary>
          <ul className="mt-2 max-h-60 overflow-y-auto">
            {issues.slice(0, limit).map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 border-t py-2"
              >
                <span className="min-w-0 break-all">
                  {item.filename} ·{" "}
                  {item.pending
                    ? "Replacement pending"
                    : item.status === "missing"
                      ? "Missing"
                      : "Failed"}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => locate(item.filename!)}
                >
                  Show in library
                </Button>
              </li>
            ))}
          </ul>
          {issues.length > limit && (
            <Button type="button" variant="link" onClick={() => setLimit(limit + 20)}>
              Show more
            </Button>
          )}
        </details>
      )}
      {scan.running && (
        <progress
          aria-label="Cloudinary verification progress"
          max={Math.max(1, scan.total)}
          value={scan.total ? scan.done : undefined}
        />
      )}
      {scan.warning && (
        <p className="text-sm text-destructive" role="alert">
          {scan.warning}
        </p>
      )}
      {scan.localOnly && (
        <p className="text-xs text-muted-foreground">
          Checks are saved in this browser. Shared history needs the managed verification update.
        </p>
      )}
      {admin && scan.done > 0 && !scan.replacementReady && !scan.warning && (
        <p className="text-xs text-muted-foreground">
          Image replacement needs the managed media update. Contact the developer to enable it.
        </p>
      )}
    </section>
  );
}

export function CloudStatus({
  check,
  running,
  inUse,
  broken,
  image,
}: {
  check: MediaHealth | undefined;
  running: boolean;
  inUse: boolean;
  broken: boolean;
  image: boolean;
}) {
  const state = check?.status;
  const Icon =
    state === "present"
      ? CircleCheck
      : state === "missing"
        ? CloudOff
        : state === "failed"
          ? CircleAlert
          : CircleDashed;
  return (
    <div className="asset-health">
      <span data-health={state ?? "waiting"}>
        <Icon size={14} aria-hidden />
        {state === "present"
          ? "Verified"
          : state === "missing"
            ? "Missing in Cloudinary"
            : state === "failed"
              ? "Verification failed"
              : running
                ? "Checking…"
                : "Not checked"}
      </span>
      {check?.pending ? (
        <small>Replacement pending. Resume with the same image.</small>
      ) : state === "missing" ? (
        <small>
          {inUse
            ? image
              ? "Protected reference. Restore the image here."
              : "Protected reference. Restore the original from backup."
            : "Only the unused library record can be removed."}
        </small>
      ) : state === "failed" ? (
        <small>{check?.reason}</small>
      ) : broken ? (
        <small>Preview unavailable. The original may still be available.</small>
      ) : null}
      {check?.history === "unknown" && (
        <small>Revision lookup unavailable. Removal is disabled.</small>
      )}
    </div>
  );
}
