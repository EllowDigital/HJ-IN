import { useState } from "react";
import { ImagePlus, Video, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MediaLibrary } from "./MediaLibrary";
import type { MediaChoice } from "@/lib/cms/media";
export function MediaPicker({
  label,
  video = false,
  portrait = false,
  uploadContext,
  value,
  onChange,
}: {
  label: string;
  video?: boolean;
  portrait?: boolean;
  uploadContext?: import("@/lib/cms/media").UploadContext;
  value: string | null;
  onChange: (asset: MediaChoice | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [replacement, setReplacement] = useState<{ before: string; next: MediaChoice } | null>(
    null,
  );
  return (
    <div className="media-choice space-y-2">
      <p className="text-sm font-semibold">{label}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          {video ? <Video /> : <ImagePlus />}
          {portrait
            ? value
              ? "Change photo"
              : "Upload or choose photo"
            : value
              ? "Change media"
              : "Choose media"}
        </Button>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title={portrait ? "Remove photo" : "Remove media"}
            aria-label={`Remove ${label}`}
            onClick={() => onChange(null)}
          >
            <X />
          </Button>
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
          </DialogHeader>
          <MediaLibrary
            imagesOnly={!video}
            videosOnly={video}
            uploadContext={uploadContext}
            onSelect={(asset) => {
              if (!value) onChange(asset);
              else if (value !== asset.id) setReplacement({ before: value, next: asset });
              setOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!replacement && replacement.before === value}
        onOpenChange={(v) => {
          if (!v) setReplacement(null);
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Replace {label}?</DialogTitle>
          {replacement && (
            <>
              {video ? (
                <video
                  controls
                  preload="metadata"
                  className="max-h-64 w-full"
                  src={replacement.next.url}
                />
              ) : (
                <img
                  className="max-h-64 w-full object-contain"
                  alt={replacement.next.alt_text_hi ?? ""}
                  src={replacement.next.url}
                />
              )}
              <p className="text-sm">
                Only this selection will change. The original stays in the library and on other
                stories.
              </p>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setReplacement(null)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    if (replacement.before === value) onChange(replacement.next);
                    setReplacement(null);
                  }}
                >
                  Use replacement
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
