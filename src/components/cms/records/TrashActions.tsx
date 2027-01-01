import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { trashContents, purgeTrash } from "@/lib/cms/trash.functions";
import { deleteMedia } from "@/lib/cms/media.functions";
type Targets = Awaited<ReturnType<typeof trashContents>>;

export function TrashActions({
  selection,
  busy,
  onComplete,
}: {
  selection: Targets;
  busy: boolean;
  onComplete: () => Promise<void>;
}) {
  const [plan, setPlan] = useState<{ items: Targets; empty: boolean } | null>(null);
  const [withMedia, setWithMedia] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [progress, setProgress] = useState("");
  const removeFile = useServerFn(deleteMedia);
  const load = useServerFn(trashContents),
    erase = useServerFn(purgeTrash);
  const operation = useMutation({
    mutationFn: async () => {
      if (!plan || confirm !== "DELETE") throw new Error("Confirm the deletion first.");
      return erase({ data: { ...plan, withMedia, confirmation: "DELETE" } });
    },
    onSuccess: async (result) => {
      setPlan(null);
      toast.success(
        "Permanently deleted " +
          result.deleted +
          " article(s)." +
          (result.kept ? " Kept " + result.kept + " shared files." : ""),
      );
      let pending = result.pending;
      // Do not scan or act on another administrator's pending or historical deletions.
      for (let start = 0; withMedia && start < result.remaining.length; start += 4) {
        setProgress("Verifying " + (result.remaining.length - start) + " remaining files…");
        const attempts = await Promise.allSettled(
          result.remaining
            .slice(start, start + 4)
            .map((id) => removeFile({ data: { id, confirmed: true } })),
        );
        pending += attempts.filter((r) => r.status === "rejected" || r.value?.ok === false).length;
      }
      setProgress("");
      if (pending)
        toast.warning(
          pending + " files still need verification. Open Incomplete deletions in Media library.",
        );
      await onComplete();
    },
  });
  function review(items: Targets, empty: boolean) {
    operation.reset();
    setWithMedia(false);
    setConfirm("");
    if (items.length) setPlan({ items, empty });
    else toast.info("Trash is already empty.");
  }
  const all = useMutation({
    mutationFn: () => load(),
    onSuccess: (items) => review(items, true),
    onError: (err) => toast.error(err.message),
  });
  const disabled = busy || all.isPending || operation.isPending;
  return (
    <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3 text-sm">
      <span className="mr-auto" role="status">
        {progress || selection.length + " selected"}
      </span>
      <Button
        variant="outline"
        disabled={disabled || !selection.length}
        onClick={() => review(selection, false)}
      >
        Delete selected forever
      </Button>
      <Button variant="destructive" disabled={disabled} onClick={() => all.mutate()}>
        <Trash2 />
        {all.isPending ? "Checking…" : "Empty Trash"}
      </Button>
      <Dialog
        open={!!plan}
        onOpenChange={(open) => {
          if (!open && !operation.isPending) setPlan(null);
        }}
      >
        <DialogContent className="cms-controls" role="alertdialog">
          <DialogHeader>
            <DialogTitle>
              {plan?.empty ? "Empty the entire Trash?" : "Permanently delete selection?"}
            </DialogTitle>
            <DialogDescription>
              This permanently removes {plan?.items.length} Hindi article(s), including their
              revisions, links and per-story statistics.{" "}
              {plan?.empty ? "This includes all pages and ignores active filters. " : ""}Linked
              translations and shared media are kept. You cannot undo this action.
            </DialogDescription>
          </DialogHeader>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              disabled={operation.isPending}
              checked={withMedia}
              onChange={(event) => setWithMedia(event.target.checked)}
              className="mt-1 size-4 shrink-0"
            />
            Also delete unshared files from these articles and their revisions from Cloudinary and
            the library.
          </label>
          <label className="space-y-2 text-sm">
            <span>Type DELETE to confirm</span>
            <Input
              value={confirm}
              disabled={operation.isPending}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="off"
            />
          </label>
          {operation.error && (
            <p role="alert" className="text-destructive">
              {operation.error.message}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={operation.isPending} onClick={() => setPlan(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={operation.isPending || confirm !== "DELETE"}
              onClick={() => operation.mutate()}
            >
              {operation.isPending ? "Deleting…" : "Delete permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
