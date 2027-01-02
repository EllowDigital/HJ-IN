import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { Subscriber } from "@/lib/cms/mail";
import { exportSubscriberBatch } from "@/lib/cms/mail.functions";
import { subscriberCsv, subscriberPageCsv } from "@/lib/cms/subscriber-export";

function saveCsv(parts: string[], name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(parts, { type: "text/csv;charset=utf-8" }));
  a.download = name;
  try {
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}

type Filters = Omit<Parameters<typeof exportSubscriberBatch>[0]["data"], "after">;
export function SubscriberExport({
  filters,
  rows,
  total,
  page,
}: {
  filters: Filters;
  rows: Subscriber[];
  total: number;
  page: number;
}) {
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  const busy = progress !== null;
  function close() {
    job.current?.abort();
    job.current = null;
    setProgress(null);
    setFailed(false);
    setOpen(false);
  }
  async function downloadAll() {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;
    setProgress(0);
    setFailed(false);
    try {
      const parts = await subscriberCsv(
        total,
        (after) =>
          exportSubscriberBatch({ data: { ...filters, ...(after ? { after } : {}) }, signal }),
        setProgress,
        signal,
      );
      if (signal.aborted) return;
      saveCsv(parts, "subscribers-filtered.csv");
      toast.success("Prepared " + total + " subscriber records for download.");
      close();
    } catch {
      if (!signal.aborted) {
        job.current = null;
        setProgress(null);
        setFailed(true);
      }
    }
  }
  return (
    <>
      <Button
        variant="outline"
        disabled={!rows.length || busy}
        onClick={() => {
          try {
            saveCsv(subscriberPageCsv(rows), "subscribers-" + (page + 1) + ".csv");
          } catch {
            toast.error("Unable to prepare this page for download.");
          }
        }}
      >
        Export this page
      </Button>
      {total > rows.length && (
        <Dialog open={open} onOpenChange={(value) => (value ? setOpen(true) : close())}>
          <DialogTrigger asChild>
            <Button variant="outline">
              <Download aria-hidden /> Export all matches ({total})
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogTitle>Export matching subscribers?</DialogTitle>
            <DialogDescription>
              The CSV will contain {total} email addresses with their language, status and category
              preferences. Keep the file private. An export does not grant consent to send mail.
            </DialogDescription>
            {progress !== null && (
              <div role="status">
                <p>
                  {progress} of {total} records prepared
                </p>
                <progress
                  aria-label="Subscriber export"
                  className="w-full"
                  value={progress}
                  max={total}
                />
              </div>
            )}
            {failed && (
              <p role="alert">
                The list changed or could not be read. Refresh subscribers and try again. No partial
                file was saved.
              </p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button disabled={busy} onClick={downloadAll}>
                {busy ? "Preparing CSV…" : "Download CSV"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
