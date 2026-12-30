import { useState, useRef, useEffect } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export function ImageCrop({
  url,
  filename,
  onSave,
  onClose,
}: {
  url: string;
  filename: string;
  onSave: (file: File) => Promise<boolean>;
  onClose: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [uploadFailed, setUploadFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement>(),
    [error, setError] = useState(false);
  const [zoom, setZoom] = useState(1),
    [x, setX] = useState(50),
    [y, setY] = useState(50),
    [width, setWidth] = useState(960),
    [ratio, setRatio] = useState(0);
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      setImage(img);
      setWidth(Math.min(img.width, 1200));
    };
    img.onerror = () => setError(true);
    img.src = url;
    return () => {
      img.onload = img.onerror = null;
    };
  }, [url]);
  useEffect(() => {
    const view = canvas.current;
    if (!image || !view) return;
    const aspect = ratio || image.width / image.height;
    const w = Math.min(image.width, image.height * aspect) / zoom;
    const h = w / aspect;
    view.width = Math.max(1, Math.floor(Math.min(w, width, 2400 * aspect)));
    view.height = Math.max(1, Math.round(view.width / aspect));
    view
      .getContext("2d")
      ?.drawImage(
        image,
        ((image.width - w) * x) / 100,
        ((image.height - h) * y) / 100,
        w,
        h,
        0,
        0,
        view.width,
        view.height,
      );
  }, [image, zoom, x, y, width, ratio]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Crop and resize</DialogTitle>
        <fieldset className="grid gap-4 min-w-0" disabled={saving}>
          <canvas
            ref={canvas}
            className="mx-auto max-h-[35dvh] max-w-full"
            aria-label="Crop preview"
          />
          <label>
            Aspect ratio{" "}
            <select value={ratio} onChange={(e) => setRatio(Number(e.target.value))}>
              <option value={0}>Original</option>
              <option value={16 / 9}>16:9</option>
              <option value={1}>1:1</option>
              <option value={4 / 3}>4:3</option>
            </select>
          </label>
          <label>
            Zoom{" "}
            <input
              type="range"
              min="1"
              max="5"
              step=".05"
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
            />
          </label>
          <label>
            Horizontal position{" "}
            <input type="range" value={x} onChange={(e) => setX(Number(e.target.value))} />
          </label>
          <label>
            Vertical position{" "}
            <input type="range" value={y} onChange={(e) => setY(Number(e.target.value))} />
          </label>
          <label>
            Maximum width in pixels{" "}
            <input
              type="number"
              min="1"
              max="1200"
              value={width}
              onChange={(e) => setWidth(Number(e.target.value))}
            />
          </label>
          {error && (
            <p role="alert">Could not prepare the image. Check the image delivery settings.</p>
          )}
          {uploadFailed && (
            <p role="alert">The new image could not be saved. Check the crop or retry.</p>
          )}
          <Button
            type="button"
            disabled={!image || error || width < 1 || width > 1200}
            onClick={async () => {
              const current = canvas.current;
              if (!current || saving) return;
              setSaving(true);
              setUploadFailed(false);
              try {
                const blob = await new Promise<Blob | null>((resolve) =>
                  current.toBlob(resolve, "image/webp", 0.92),
                );
                if (!blob) throw new Error("Could not export image.");
                const ok = await onSave(
                  new File([blob], filename.replace(/\.[^.]+$/, "") + "-crop.webp", {
                    type: blob.type,
                  }),
                );
                if (ok) onClose();
                else setUploadFailed(true);
              } catch {
                setUploadFailed(true);
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "Saving image…" : "Upload as a new image"}
          </Button>
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}
