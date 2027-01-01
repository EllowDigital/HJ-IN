import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { systemHealth } from "@/lib/cms/desk.functions";
export default function PlatformHealth() {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ["desk", "health"],
    queryFn: () => systemHealth(),
    enabled: open,
    retry: false,
    staleTime: 30000,
  });
  const result = query.data;
  return (
    <details
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="cms-panel mb-4 px-4 py-3 text-sm"
    >
      <summary className="cursor-pointer font-semibold">Developer · System health</summary>
      {open && (
        <div className="mt-3 space-y-3">
          {query.isError ? (
            <p role="alert">Checks unavailable. Verify access and database configuration.</p>
          ) : !result ? (
            <p role="status">Checking the newsroom…</p>
          ) : (
            <>
              <p>
                Checked {new Date(result.checkedAt).toLocaleString()} · Database reachable ·{" "}
                {result.activeOwner
                  ? "Original Developer has active Super Admin access"
                  : "Owner access needs attention"}
              </p>
              <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {result.counts.map(([label, count]) => (
                  <div className="rounded border p-3" key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="mt-1 text-lg font-semibold tabular-nums">
                      {count ?? "Unavailable"}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="text-muted-foreground">
                Local configuration checks only · Cloudinary keys{" "}
                {result.cloudinary ? "present" : "missing"} · Mail{" "}
                {result.mail ? "configured" : "off"} · Newsletters{" "}
                {result.newsletters ? "configured" : "off"} · Setup switch{" "}
                {result.setup ? "on" : "off"}
              </p>
            </>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={query.isFetching}
            onClick={() => query.refetch()}
          >
            Refresh checks
          </Button>
        </div>
      )}
    </details>
  );
}
