import { useEffect, useState } from "react";
import { ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { replacementMime, replacementLimit } from "@/lib/cms/media";

export type ImageTarget = {
  id: string;
  filename: string;
  format: string;
  version: number;
  url: string;
  inUse: boolean;
  mode: "restore" | "replace" | "resume";
};
export function ReplaceImageDialog({
  target,
  onClose,
  onSave,
}: {
  target: ImageTarget;
  onClose: () => void;
  onSave: (data: FormData) => Promise<string>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [src, setSrc] = useState("");
  const [pending, setPending] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  function choose(input: File | undefined) {
    setError("");
    setConfirmed(false);
    setLoaded(false);
    setSrc("");
    setFile(null);
    if (!input) return;
    if (!replacementMime.includes(input.type) || input.size > replacementLimit || !input.size) {
      setError("Choose a JPEG, PNG, WebP or AVIF up to 4 MB.");
      return;
    }
    setFile(input);
  }
  const title =
    target.mode === "restore"
      ? "Restore image"
      : target.mode === "resume"
        ? "Resume replacement"
        : "Replace image";
  async function save() {
    if (!file || !loaded || !confirmed || pending) return;
    const data = new FormData();
    data.set("file", file);
    data.set("version", String(target.version));
    data.set("mode", target.mode);
    data.set("id", target.id);
    data.set("confirmed", "yes");
    setError("");
    setPending(true);
    try {
      const problem = await onSave(data);
      if (problem) setError(problem);
      else onClose();
    } catch {
      setError("No confirmation received. Verify the library before retrying.");
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent aria-describedby={undefined} className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="grid min-w-0 gap-1">
          <strong className="break-all">{target.filename}</strong>
          <p className="text-sm text-muted-foreground">
            The filename, media ID and public ID stay the same. Every use of this image, including
            published stories and saved revisions, will show the new version.
          </p>
          {target.mode === "resume" && (
            <p className="text-sm">
              Choose the same file as before. Allow 90 seconds for the previous attempt to finish.
            </p>
          )}
        </div>
        <fieldset disabled={pending} className="grid min-w-0 gap-4">
          <label className="grid min-w-0 gap-1 text-sm font-semibold">
            New image
            <Input
              type="file"
              accept={replacementMime.join(",")}
              onChange={(e) => choose(e.currentTarget.files?.[0])}
            />
            <span className="text-xs font-normal text-muted-foreground">
              JPEG, PNG, WebP or AVIF up to 4 MB. Saved as {target.format.toUpperCase()}.
            </span>
          </label>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="grid h-32 place-items-center rounded-md bg-secondary">
                {target.url && target.mode === "replace" ? (
                  <img
                    className="h-32 w-full object-contain"
                    src={target.url}
                    alt="Current image"
                  />
                ) : (
                  "No current preview"
                )}
              </div>
              Current
            </div>
            <div>
              <div className="grid h-32 place-items-center rounded-md bg-secondary">
                {src ? (
                  <img
                    key={src}
                    className="h-32 w-full object-contain"
                    alt="New image preview"
                    src={src}
                    onLoad={() => setLoaded(true)}
                    onError={() => {
                      choose(undefined);
                      setError("Cannot display this image. Choose a valid image.");
                    }}
                  />
                ) : (
                  <ImagePlus aria-hidden />
                )}
              </div>
              New
            </div>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              disabled={!loaded}
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Apply this image everywhere the file is used.
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={pending || !confirmed || !loaded}
              onClick={() => void save()}
            >
              {pending ? "Saving image…" : title}
            </Button>
          </div>
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}
