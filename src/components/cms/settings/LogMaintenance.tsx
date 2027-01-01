import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, Loader2 } from "lucide-react";
import { getAuditLogCount, clearAuditLogs } from "@/lib/cms/logs.functions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

function entries(count: number) {
  return count === 1 ? "entry" : "entries";
}

export function LogMaintenance() {
  const client = useQueryClient();
  const countFn = useServerFn(getAuditLogCount);
  const clearFn = useServerFn(clearAuditLogs);
  const [reviewed, setReviewed] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const logs = useQuery({ queryKey: ["cms-audit-count"], queryFn: () => countFn(), retry: false });
  const clear = useMutation({
    mutationFn: (expectedCount: number) => clearFn({ data: { confirmed: true, expectedCount } }),
    onError: () => void logs.refetch(),
    onSuccess: async (result) => {
      setReviewed(null);
      setMessage(`${result.deleted} log ${entries(result.deleted)} deleted.`);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["cms-audit-count"] }),
        client.invalidateQueries({ queryKey: ["cms-dashboard"] }),
        client.invalidateQueries({ queryKey: ["cms-records", "audit_logs"] }),
      ]);
    },
  });
  return (
    <section className="mt-10 border-t-2 border-border pt-6">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <h2 className="text-xl">Activity logs</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {logs.isPending
              ? "Checking logs…"
              : logs.error
                ? "Log count unavailable."
                : `${logs.data.count} saved ${entries(logs.data.count)}`}
          </p>
        </div>
        {logs.data?.canClear && (
          <Button
            variant="outline"
            disabled={!logs.data.count || logs.isFetching || logs.isError || clear.isPending}
            onClick={() => {
              clear.reset();
              setMessage("");
              setReviewed(logs.data.count);
            }}
          >
            <Trash2 /> Clear logs
          </Button>
        )}
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        Only a Super Admin can clear history. A record of the cleanup remains. Articles, staff,
        messages and analytics are kept.
      </p>
      {message && (
        <p role="status" className="mt-3 text-sm">
          {message}
        </p>
      )}
      <Dialog
        open={reviewed !== null}
        onOpenChange={(next) => {
          if (!next && !clear.isPending) setReviewed(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Permanently clear activity logs?</DialogTitle>
            <DialogDescription>
              This permanently deletes {reviewed} audit {entries(reviewed ?? 0)}. A cleanup receipt
              will remain. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {reviewed !== logs.data?.count || logs.isError ? (
            <p role="alert" className="text-sm text-destructive">
              Activity changed or could not be verified. Cancel and review the log count again.
            </p>
          ) : (
            clear.error && (
              <p role="alert" className="text-sm text-destructive">
                {clear.error instanceof Error ? clear.error.message : "Could not clear logs."}
              </p>
            )
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={clear.isPending} onClick={() => setReviewed(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={
                clear.isPending || logs.isFetching || logs.isError || reviewed !== logs.data?.count
              }
              onClick={() => reviewed && clear.mutate(reviewed)}
            >
              {clear.isPending ? (
                <Loader2 className="animate-spin motion-reduce:animate-none" />
              ) : (
                <Trash2 />
              )}
              {clear.isPending ? "Clearing…" : "Delete logs permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
