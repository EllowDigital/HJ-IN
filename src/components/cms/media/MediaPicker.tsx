import { useState } from "react";
import { ImagePlus, Video, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MediaLibrary } from "./MediaLibrary";
import type { MediaChoice } from "@/lib/cms/media";
export function MediaPicker({
  label,
  video = false,
  uploadContext,
  value,
  onChange,
}: {
  label: string;
  video?: boolean;
  uploadContext?: import("@/lib/cms/media").UploadContext;
  value: string | null;
  onChange: (asset: MediaChoice | null) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="media-choice space-y-2">
      <p className="text-sm font-semibold">{label}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          {video ? <Video /> : <ImagePlus />}
          {value ? "Change media" : "Choose media"}
        </Button>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="Remove media"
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
              onChange(asset);
              setOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
