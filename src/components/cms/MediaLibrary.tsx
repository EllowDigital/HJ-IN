import { notifyPublicationChange } from "@/lib/public-cache";
import { GridSkeleton } from "@/components/loading/Loaders";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  authorizeUpload,
  finalizeUpload,
  listMedia,
  mediaFilters,
  mediaPreview,
  deleteMedia,
  pendingMedia,
  updateMediaMetadata,
} from "@/lib/cms/media.functions";
import type { MediaChoice, UploadContext } from "@/lib/cms/media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Upload, Eye, ChevronLeft, ChevronRight, Trash2, Pencil, Check, Crop } from "lucide-react";
import { toast } from "sonner";
import { CMSPageHeader, CMSEmptyState } from "./WorkspaceUI";

type Asset = Awaited<ReturnType<typeof listMedia>>["rows"][number];

import { storySlug } from "@/lib/cms/slug";

import { validateMedia } from "@/lib/cms/permissions";
import { ImageCrop } from "./ImageCrop";
const modes = { grid: "Grid", table: "Table", list: "List", compact: "Compact" } as const;
type Mode = keyof typeof modes;
const defaults = {
  article: "",
  category: "",
  location: "",
  uploader: "",
  date: "",
  used: "" as "" | "true" | "false",
  min: 0,
  max: 52428800,
};
const message = (e: unknown) =>
  e instanceof Error && !/[ऀ-ॿ]/.test(e.message)
    ? e.message
    : "Could not complete this action. Check your connection and permissions.";
export function MediaLibrary({
  onSelect,
  imagesOnly = false,
  videosOnly = false,
  uploadContext,
}: {
  onSelect?: (asset: MediaChoice) => void;
  imagesOnly?: boolean;
  videosOnly?: boolean;
  uploadContext?: UploadContext | undefined;
}) {
  // Keep the signed request for any file whose provider transfer already succeeded.
  // Retrying the same file completes the existing row without sending its bytes again.
  const pendingRequests = useRef(new Map<string, string>());
  const authorize = useServerFn(authorizeUpload),
    finalize = useServerFn(finalizeUpload),
    list = useServerFn(listMedia),
    remove = useServerFn(deleteMedia),
    update = useServerFn(updateMediaMetadata),
    options = useServerFn(mediaFilters),
    preview = useServerFn(mediaPreview);
  const client = useQueryClient(),
    input = useRef<HTMLInputElement>(null),
    lock = useRef(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("grid"),
    [page, setPage] = useState(0),
    [q, setQ] = useState(""),
    [filters, setFilters] = useState(defaults),
    [type, setType] = useState<"all" | "image" | "video">(
      imagesOnly ? "image" : videosOnly ? "video" : "all",
    );
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [progress, setProgress] = useState(0),
    [selected, setSelected] = useState<Asset[]>([]),
    [detail, setDetail] = useState<Asset | null>(null),
    [editing, setEditing] = useState<Asset | null>(null),
    [crop, setCrop] = useState<Asset | null>(null);
  useEffect(() => {
    try {
      const v = localStorage.getItem("hj-media-view");
      if (v && Object.hasOwn(modes, v)) setMode(v as Mode);
    } catch {
      /* storage is optional */
    }
  }, []);
  const search = useDebouncedValue(q.trim()),
    location = useDebouncedValue(filters.location),
    article = useDebouncedValue(filters.article);
  const params = { ...filters, location, article, page, q: search, type };
  const assets = useQuery({
    queryKey: ["cms-media", params],
    queryFn: () => list({ data: params }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const checkQueue = useServerFn(pendingMedia);
  const queue = useQuery({
    queryKey: ["cms-cleanup"],
    queryFn: () => checkQueue(),
    enabled: !!assets.data?.canDelete && !onSelect,
    retry: false,
  });
  const info = useQuery({
    queryKey: ["media-options"],
    enabled: filtersOpen,
    queryFn: () => options(),
    staleTime: 60000,
    retry: false,
  });
  const rows = assets.data?.rows ?? [];
  const busy = pending || assets.isPlaceholderData;
  function reset() {
    setPage(0);
    setSelected([]);
  }
  function filter(next: Partial<typeof filters>) {
    reset();
    setFilters({ ...filters, ...next });
  }
  async function refresh() {
    notifyPublicationChange();
    await Promise.all(
      [
        "cms-media",
        "cms-cleanup",
        "cms-dashboard",
        "published-news",
        "published-list",
        "story",
      ].map((key) => client.invalidateQueries({ queryKey: [key] })),
    );
  }
  async function upload(files: File[], original?: string) {
    if (!files.length || lock.current) return;
    lock.current = true;
    setPending(true);
    setError("");
    setProgress(0);
    const errors: string[] = [];
    let done = 0;
    try {
      for (const [i, file] of files.entries()) {
        try {
          const kind = file.type.startsWith("video/") ? "video" : "image";
          if (
            !/^(image\/(jpeg|webp|avif|png)|video\/(mp4|quicktime|webm))$/.test(file.type) ||
            (imagesOnly && kind !== "image") ||
            (videosOnly && kind !== "video") ||
            !validateMedia(kind, file.size)
          )
            throw new Error("Choose a supported image up to 10 MB or video up to 50 MB.");
          const hash = Array.from(
            new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())),
            (v) => v.toString(16).padStart(2, "0"),
          ).join("");
          const retryId = pendingRequests.current.get(hash);
          if (retryId) {
            await finalize({ data: { requestId: retryId } });
            pendingRequests.current.delete(hash);
            done++;
            setProgress(Math.round((100 * (i + 1)) / files.length));
            continue;
          }
          const auth = await authorize({
            data: {
              type: kind,
              bytes: file.size,
              purpose: kind === "image" ? "articles/images" : "articles/videos",
              title: uploadContext?.title || file.name.replace(/\.[^.]+$/, "").slice(0, 120),
              number: uploadContext?.number,
              kind: uploadContext?.kind ?? "media",
              hash,
              original: (original ?? file.name).slice(-255),
            },
          });
          const form = new FormData();
          form.set("file", file);
          for (const [key, value] of Object.entries(auth.params)) form.set(key, String(value));
          form.set("signature", auth.signature);
          form.set("api_key", auth.apiKey);
          form.set("signature_algorithm", "sha256");
          await new Promise<void>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", `https://api.cloudinary.com/v1_1/${auth.cloud}/${kind}/upload`);
            xhr.timeout = 180000;
            xhr.upload.onprogress = (e) => {
              if (e.lengthComputable)
                setProgress(Math.floor((100 * (i + (0.9 * e.loaded) / e.total)) / files.length));
            };
            const fail = () =>
              reject(new Error("Upload failed. Videos must be 120 seconds or shorter."));
            xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : fail());
            xhr.onerror = xhr.ontimeout = xhr.onabort = fail;
            xhr.send(form);
          });
          pendingRequests.current.set(hash, auth.requestId);
          try {
            await finalize({ data: { requestId: auth.requestId } });
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 750));
            await finalize({ data: { requestId: auth.requestId } });
          }
          pendingRequests.current.delete(hash);
          done++;
          setProgress(Math.round((100 * (i + 1)) / files.length));
        } catch (e) {
          errors.push(file.name + " · " + message(e));
        }
      }
      if (done) {
        setQ("");
        setFilters(defaults);
        reset();
        if (!imagesOnly && !videosOnly) setType("all");
        await refresh();
        toast.success(done + " files uploaded.");
      }
      setError(errors.join(" · "));
    } finally {
      lock.current = false;
      setPending(false);
      setProgress(0);
    }
  }
  async function saveMetadata() {
    if (!editing || pending) return;
    if (
      [editing.title, editing.caption_hi, editing.alt_text_hi].some(
        (v) => v?.trim() && !/[ऀ-ॿ]/.test(v),
      )
    ) {
      toast.error("Use Hindi for the image title, caption and alt text.");
      return;
    }
    setPending(true);
    try {
      const filename = storySlug(editing.filename.replace(/\.[^.]+$/, "")) + "." + editing.format;
      await update({
        data: {
          id: editing.id,
          filename,
          title: editing.title,
          alt_text_hi: editing.alt_text_hi ?? "",
          caption_hi: editing.caption_hi ?? "",
          credit: editing.credit ?? "",
        },
      });
      setEditing((current) =>
        current?.id === editing.id && current.filename === editing.filename
          ? { ...current, filename }
          : current,
      );
      setSelected([]);
      await refresh();
      toast.success("Media details saved.");
    } catch {
      toast.error("Check the filename and your editing permissions.");
    } finally {
      setPending(false);
    }
  }
  async function erase(chosen: { id: string; inUse: boolean }[], name?: string) {
    if (
      busy ||
      !chosen.length ||
      chosen.some((a) => a.inUse) ||
      !window.confirm(
        (name ?? chosen.length + " selected file(s)") +
          " will be permanently removed from Cloudinary and the media library. This cannot be undone. Continue?",
      )
    )
      return;
    setPending(true);
    let failed = 0;
    try {
      for (const a of chosen)
        try {
          await remove({ data: { id: a.id, confirmed: true } });
        } catch {
          failed++;
        }
      setSelected([]);
      setPage(0);
      await refresh();
      if (failed)
        setError(
          failed +
            " files could not be deleted. Check usage, including revisions, or retry under Incomplete deletions.",
        );
      else toast.success("Files deleted.");
    } finally {
      setPending(false);
    }
  }
  async function open(a: Asset, action: "view" | "pick" | "crop") {
    try {
      const { url } = await preview({ data: { id: a.id } });
      const asset = { ...a, url };
      if (action === "pick") onSelect?.(asset);
      else if (action === "crop") setCrop(asset);
      else setDetail(asset);
    } catch {
      toast.error("Could not open this file.");
    }
  }
  function controls(a: Asset) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        {onSelect && (
          <Button type="button" disabled={busy} onClick={() => open(a, "pick")}>
            <Check />
            Select
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Preview"
          onClick={() => open(a, "view")}
        >
          <Eye />
        </Button>
        {a.editable && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Edit details"
            onClick={() => setEditing(a)}
          >
            <Pencil />
          </Button>
        )}
        {a.resource_type === "image" && !videosOnly && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Crop or resize"
            onClick={() => open(a, "crop")}
          >
            <Crop />
          </Button>
        )}
        {assets.data?.canDelete && !onSelect && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={busy || a.inUse}
            title={a.inUse ? "In use" : "Delete file"}
            aria-label="Delete file"
            onClick={() => erase([a], a.filename)}
          >
            <Trash2 />
          </Button>
        )}
      </div>
    );
  }
  function thumbnail(a: Asset) {
    return (
      <button
        type="button"
        aria-label={a.title || a.filename}
        className={
          "relative block shrink-0 bg-secondary " +
          (mode === "grid" ? "aspect-video w-full" : mode === "compact" ? "size-12" : "size-16")
        }
        onClick={() => open(a, onSelect ? "pick" : "view")}
      >
        {a.resource_type === "image" ? (
          <img
            loading="lazy"
            decoding="async"
            className="size-full object-contain"
            src={a.url}
            alt={a.alt_text_hi ?? ""}
          />
        ) : (
          <span>Video</span>
        )}
      </button>
    );
  }
  function summary(a: Asset) {
    return (
      <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
        <p className="font-semibold">{a.title || a.filename}</p>
        {a.title && <small>{a.filename}</small>}
        <p className="text-xs text-muted-foreground">
          {Math.ceil(a.bytes / 1024)} KB · {a.inUse ? "In use" : "Unused"}
        </p>
        {mode !== "compact" && <small>{new Date(a.created_at).toLocaleDateString("en-IN")}</small>}
      </div>
    );
  }
  function check(a: Asset) {
    return !onSelect && assets.data?.canDelete ? (
      <input
        type="checkbox"
        aria-label={a.filename + " Select"}
        disabled={a.inUse || busy}
        checked={selected.some((x) => x.id === a.id)}
        onChange={(e) =>
          setSelected(e.target.checked ? [...selected, a] : selected.filter((x) => x.id !== a.id))
        }
      />
    ) : null;
  }
  return (
    <div
      className="media-library min-w-0 space-y-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void upload(Array.from(e.dataTransfer.files));
      }}
    >
      {!onSelect && (
        <CMSPageHeader
          title="Media Library"
          description="Find images and videos, upload files and check where they appear."
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-primary/50 bg-background p-5">
        <div>
          <strong>Drop files here</strong>
          <p className="text-xs">Images up to 10 MB · Videos up to 50 MB and 120 seconds</p>
        </div>
        <input
          type="file"
          hidden
          multiple
          ref={input}
          accept={[
            ...(!videosOnly ? ["image/jpeg,image/png,image/webp,image/avif"] : []),
            ...(!imagesOnly ? ["video/mp4,video/webm,video/quicktime"] : []),
          ].join(",")}
          onChange={(e) => {
            void upload(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <Button type="button" disabled={pending} onClick={() => input.current?.click()}>
          <Upload />
          Upload files
        </Button>
        {pending && !editing && (
          <progress
            className="w-full"
            aria-label="Upload progress"
            max="100"
            value={progress || undefined}
          />
        )}
      </div>
      {error && (
        <p role="alert" className="break-words text-destructive">
          {error}
        </p>
      )}
      <Input
        type="search"
        aria-label="Search media"
        maxLength={120}
        placeholder="Search files, articles, IDs, categories, tags or dates"
        value={q}
        onChange={(e) => {
          reset();
          setQ(e.target.value);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        {!imagesOnly && !videosOnly && (
          <select
            aria-label="Media type"
            value={type}
            onChange={(e) => {
              reset();
              setType(e.target.value as typeof type);
            }}
          >
            <option value="all">All types</option>
            <option value="image">Image</option>
            <option value="video">Video</option>
          </select>
        )}
        {Object.entries(modes).map(([key, label]) => (
          <Button
            type="button"
            key={key}
            aria-pressed={mode === key}
            variant={mode === key ? "default" : "outline"}
            onClick={() => {
              setMode(key as Mode);
              try {
                localStorage.setItem("hj-media-view", key);
              } catch {
                /* optional */
              }
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <details
        className="cms-panel px-4"
        onToggle={(event) => setFiltersOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer py-3 font-semibold">
          Filters
          {Object.keys(defaults).some(
            (key) =>
              filters[key as keyof typeof filters] !== defaults[key as keyof typeof defaults],
          )
            ? " · Active"
            : ""}
        </summary>
        {info.isFetching && <p role="status">Loading filter options…</p>}
        {info.error && (
          <p role="alert">
            Filter options are unavailable.{" "}
            <Button type="button" variant="link" onClick={() => info.refetch()}>
              Retry
            </Button>
          </p>
        )}
        <div className="grid gap-3 py-3 sm:grid-cols-2 lg:grid-cols-3 [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1 [&_label]:text-sm">
          <label>
            Article ID
            <Input
              inputMode="numeric"
              value={filters.article}
              onChange={(e) => filter({ article: e.target.value.replace(/\D/g, "").slice(0, 15) })}
            />
          </label>
          <label>
            Category
            <select value={filters.category} onChange={(e) => filter({ category: e.target.value })}>
              <option value="">All</option>
              {info.data?.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name_hi}
                </option>
              ))}
            </select>
          </label>
          <label>
            Country, state, district or city
            <Input
              maxLength={80}
              value={filters.location}
              onChange={(e) => filter({ location: e.target.value })}
            />
          </label>
          <label>
            Upload date
            <Input
              type="date"
              value={filters.date}
              onChange={(e) => filter({ date: e.target.value })}
            />
          </label>
          <label>
            Uploaded by
            <select value={filters.uploader} onChange={(e) => filter({ uploader: e.target.value })}>
              <option value="">All</option>
              {info.data?.uploaders.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Usage
            <select
              value={filters.used}
              onChange={(e) => filter({ used: e.target.value as typeof filters.used })}
            >
              <option value="">All</option>
              <option value="true">In use</option>
              <option value="false">Unused</option>
            </select>
          </label>
          <label>
            File size
            <select
              value={filters.min}
              onChange={(e) => {
                const min = Number(e.target.value);
                filter({
                  min,
                  max:
                    min === 0
                      ? 52428800
                      : min === 1
                        ? 1048575
                        : min === 1048576
                          ? 5242879
                          : 52428800,
                });
              }}
            >
              <option value={0}>All</option>
              <option value={1}>Under 1 MB</option>
              <option value={1048576}>1 to 5 MB</option>
              <option value={5242880}>5 MB or more</option>
            </select>
          </label>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              reset();
              setQ("");
              setFilters(defaults);
              setType(imagesOnly ? "image" : videosOnly ? "video" : "all");
            }}
          >
            Clear filters
          </Button>
        </div>
        {info.error && <p role="alert">Categories and uploaders could not be loaded.</p>}
      </details>
      {assets.data?.canDelete && !onSelect && queue.error && (
        <p role="alert">
          Incomplete deletions could not be checked.{" "}
          <button onClick={() => queue.refetch()}>Retry</button>
        </p>
      )}
      {assets.data?.canDelete && !onSelect && !!queue.data?.length && (
        <details className="cms-panel p-4 text-sm">
          <summary className="cursor-pointer font-semibold">
            Incomplete deletions ({queue.data.length})
          </summary>
          <p className="my-2 text-muted-foreground">
            Retry interrupted removals here. Older records marked deleted require a separate
            verification before their database records are removed.
          </p>
          {queue.data.map((item) => (
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-t py-2"
              key={item.id}
            >
              <span className="break-all">
                {item.name} · {item.legacy ? "Previously deleted" : "Pending"}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => erase([{ id: item.id, inUse: false }], item.name)}
              >
                {item.legacy ? "Verify and remove" : "Retry deletion"}
              </Button>
            </div>
          ))}
        </details>
      )}
      {assets.data?.canDelete && !onSelect && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Button
            variant="outline"
            disabled={busy || !rows.some((a) => !a.inUse)}
            onClick={() => setSelected(selected.length ? [] : rows.filter((a) => !a.inUse))}
          >
            {selected.length ? "Clear selection" : "Select unused files on this page"}
          </Button>
          {selected.length > 0 && (
            <Button disabled={busy} onClick={() => erase(selected)}>
              {selected.length} files to delete
            </Button>
          )}
        </div>
      )}
      {assets.isPending ? (
        <GridSkeleton />
      ) : assets.error ? (
        <div role="alert">
          Could not load media.<Button onClick={() => assets.refetch()}>Retry</Button>
        </div>
      ) : !rows.length ? (
        <CMSEmptyState title="No files found" description="Change the filters or upload a file." />
      ) : mode === "table" ? (
        <table className="w-full table-fixed text-left text-sm">
          <thead>
            <tr>
              <th className="w-[27%]">Media</th>
              <th>Details</th>
              <th className="w-[34%]">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className="border-t">
                <td className="py-2">
                  {check(a)}
                  {thumbnail(a)}
                </td>
                <td className="pr-2">{summary(a)}</td>
                <td>{controls(a)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div
          className={
            mode === "grid"
              ? "grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-4"
              : "grid gap-2"
          }
        >
          {rows.map((a) => (
            <article
              key={a.id}
              className={
                "min-w-0 gap-3 border p-2 " +
                (mode === "grid" ? "grid content-start" : "flex flex-wrap items-center")
              }
            >
              {check(a)}
              {thumbnail(a)}
              <div className="min-w-0 flex-1">{summary(a)}</div>
              {controls(a)}
            </article>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span aria-live="polite">
          {assets.isFetching
            ? "Searching…"
            : (assets.data?.count ?? 0) + " files · Page " + (page + 1)}
        </span>
        <div className="flex gap-2">
          <Button
            variant="outline"
            type="button"
            disabled={page === 0 || busy}
            onClick={() => {
              setSelected([]);
              setPage(page - 1);
            }}
          >
            <ChevronLeft /> Previous
          </Button>
          <Button
            variant="outline"
            type="button"
            disabled={busy || (page + 1) * 20 >= (assets.data?.count ?? 0)}
            onClick={() => {
              setSelected([]);
              setPage(page + 1);
            }}
          >
            Next <ChevronRight />
          </Button>
        </div>
      </div>
      <Dialog
        open={Boolean(detail)}
        onOpenChange={(o) => {
          if (!o) setDetail(null);
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Media details</DialogTitle>
          </DialogHeader>
          {detail && (
            <>
              {detail.resource_type === "image" ? (
                <img
                  src={detail.url}
                  alt={detail.alt_text_hi ?? ""}
                  className="max-h-[50dvh] w-full object-contain"
                />
              ) : (
                <video src={detail.url} controls className="w-full" />
              )}
              {summary(detail)}
              <p>
                {detail.width} × {detail.height} · {detail.original_name || detail.filename}
              </p>
              <p>
                {detail.caption_hi} {detail.credit}
              </p>
              {detail.stories.map((s) => (
                <p key={s.number}>
                  #{s.number} · {s.title}
                </p>
              ))}
              {onSelect && (
                <Button
                  type="button"
                  onClick={() => {
                    onSelect(detail);
                    setDetail(null);
                  }}
                >
                  Select
                </Button>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(editing)}
        onOpenChange={(o) => {
          if (!o && !pending) setEditing(null);
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Edit media details</DialogTitle>
          {editing && (
            <>
              <Label className="grid gap-2">
                File name (.{editing.format})
                <Input
                  maxLength={120}
                  value={editing.filename.replace(/\.[^.]+$/, "")}
                  onChange={(e) =>
                    setEditing({ ...editing, filename: e.target.value + "." + editing.format })
                  }
                />
              </Label>
              {(["title", "alt_text_hi", "caption_hi", "credit"] as const).map((k) => (
                <Label className="grid gap-2" key={k}>
                  {
                    {
                      title: "Image Title",
                      alt_text_hi: "Image Alt Text",
                      caption_hi: "Image Caption",
                      credit: "Credit",
                    }[k]
                  }
                  <Input
                    lang="hi"
                    placeholder={
                      {
                        title: "तस्वीर का शीर्षक लिखें",
                        caption_hi: "तस्वीर का विवरण लिखें",
                        alt_text_hi: "तस्वीर का वैकल्पिक विवरण लिखें",
                        credit: "स्रोत लिखें",
                      }[k]
                    }
                    maxLength={k === "title" ? 300 : k === "caption_hi" ? 2000 : 500}
                    value={editing[k] ?? ""}
                    onChange={(e) => setEditing({ ...editing, [k]: e.target.value })}
                  />
                </Label>
              ))}
              <Button
                variant="outline"
                disabled={pending}
                type="button"
                onClick={() => setEditing(null)}
              >
                Close
              </Button>
              <Button disabled={pending} type="button" onClick={saveMetadata}>
                {pending ? "Saving…" : "Save details"}
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
      {crop && (
        <ImageCrop
          url={crop.url}
          filename={crop.filename}
          onClose={() => setCrop(null)}
          onSave={(file) => {
            setCrop(null);
            void upload([file], crop.original_name ?? crop.filename);
          }}
        />
      )}
    </div>
  );
}
