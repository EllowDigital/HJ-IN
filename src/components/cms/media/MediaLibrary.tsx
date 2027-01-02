import { notifyPublicationChange } from "@/lib/public-cache";
import { GridSkeleton } from "@/components/loading/Loaders";
import { useEffect, useId, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceLayout } from "@/hooks/useWorkspacePreference";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  authorizeUpload,
  finalizeUpload,
  listMedia,
  mediaFilters,
  mediaPreview,
  deleteMedia,
  replaceMediaImage,
  pendingMedia,
  updateMediaMetadata,
} from "@/lib/cms/media.functions";
import { mediaDigest, mediaRightsLine, readMediaRights, mediaRightsFields } from "@/lib/cms/media";
import type { MediaChoice, UploadContext } from "@/lib/cms/media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  SlidersHorizontal,
  Search,
  Images,
  Film,
  Upload,
  Eye,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Pencil,
  Check,
  Crop,
  ImageUp,
  ImageOff,
} from "lucide-react";
import { toast } from "sonner";
import { CMSPageHeader, CMSEmptyState, LayoutSwitch } from "@/components/cms/workspace/WorkspaceUI";

type Asset = Awaited<ReturnType<typeof listMedia>>["rows"][number];

import { storySlug } from "@/lib/cms/slug";

import { validateMedia } from "@/lib/cms/permissions";
import { ImageCrop } from "./ImageCrop";
import { CloudStatus, VerificationPanel } from "./MediaVerification";
import { useMediaVerification } from "./useMediaVerification";
import { ReplaceImageDialog, type ImageTarget } from "./ReplaceImageDialog";

type Removal = { id: string; name: string; missingOnly: boolean; version?: number };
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
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [rights, setRights] = useState(() => readMediaRights(null));
  const [editError, setEditError] = useState("");
  const pendingRequests = useRef(new Map<string, string>());
  const authorize = useServerFn(authorizeUpload),
    finalize = useServerFn(finalizeUpload),
    list = useServerFn(listMedia),
    remove = useServerFn(deleteMedia),
    replace = useServerFn(replaceMediaImage),
    update = useServerFn(updateMediaMetadata),
    options = useServerFn(mediaFilters),
    preview = useServerFn(mediaPreview);
  const client = useQueryClient(),
    input = useRef<HTMLInputElement>(null),
    lock = useRef(false);
  const panelId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mode, setMode] = useWorkspaceLayout(
    onSelect ? (videosOnly ? "video-picker" : "image-picker") : "media",
    "grid",
  );
  const [page, setPage] = useState(0),
    [q, setQ] = useState(""),
    [filters, setFilters] = useState(defaults),
    [type, setType] = useState<"all" | "image" | "video">(
      imagesOnly ? "image" : videosOnly ? "video" : "all",
    );
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [progress, setProgress] = useState(0),
    [selected, setSelected] = useState<Asset[]>([]),
    [replacement, setReplacement] = useState<ImageTarget | null>(null),
    [removal, setRemoval] = useState<Removal[]>([]),
    [detail, setDetail] = useState<Asset | null>(null),
    [editing, setEditing] = useState<Asset | null>(null),
    [crop, setCrop] = useState<Asset | null>(null);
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
  const [unavailable, setUnavailable] = useState<Record<string, boolean>>({});
  const verification = useMediaVerification(!onSelect && !!assets.data, !!assets.data?.canDelete);
  const { scan } = verification;
  function status(a: Asset) {
    const check = scan.results.get(a.id);
    return check?.version === a.version ? check : undefined;
  }
  function failed(id: string) {
    setUnavailable((old) => ({ ...old, [id]: true }));
  }
  function canPick(a: Asset) {
    return Boolean(a.url) && !unavailable[a.id] && status(a)?.status !== "missing";
  }
  function removable(a: Asset) {
    const check = status(a);
    return (
      !a.inUse &&
      !!check &&
      !check.pending &&
      check.status !== "failed" &&
      check.history !== "unknown"
    );
  }
  const rows = (assets.data?.rows ?? []).map((a) => {
    const history = status(a)?.history;
    return history && history !== "unknown" ? { ...a, inUse: true, retention: history } : a;
  });
  const busy = pending || assets.isPlaceholderData;
  function verifyAll() {
    if (busy || scan.running) return;
    setError("");
    setSelected([]);
    setUnavailable({});
    void assets.refetch();
    verification.start(true);
  }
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
        ...(!onSelect
          ? [
              "published-authors",
              "publication-settings",
              "article-options",
              "editorial-article",
              "cms-records",
              "directory",
              "cms-articles",
              "article-history",
            ]
          : []),
        "story",
      ].map((key) => client.invalidateQueries({ queryKey: [key] })),
    );
  }
  async function completeTransfer(requestId: string) {
    const result = await finalize({ data: { requestId } });
    if ("version" in result && typeof result.version === "number")
      verification.received(result.id, result.version);
    return result.id;
  }
  async function upload(files: File[], original?: string) {
    if (!files.length || lock.current) return false;
    lock.current = true;
    setPending(true);
    setError("");
    setProgress(0);
    const errors: string[] = [];
    const hashes = new Set<string>();
    let done = 0;
    let uploadedId: string | undefined;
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
          const hash = await mediaDigest(file);
          if (hashes.has(hash)) throw new Error("Duplicate file skipped.");
          hashes.add(hash);
          const retryId = pendingRequests.current.get(hash);
          if (retryId) {
            uploadedId = await completeTransfer(retryId);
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
            uploadedId = await completeTransfer(auth.requestId);
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 750));
            uploadedId = await completeTransfer(auth.requestId);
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
        if (!onSelect) verification.start();
        toast.success(done === 1 ? "File uploaded." : done + " files uploaded.");
        // Only a single successful upload has an unambiguous picker result.
        if (active.current && files.length === 1 && onSelect && uploadedId) {
          try {
            const { url } = await preview({ data: { id: uploadedId } });
            if (active.current)
              onSelect({
                id: uploadedId,
                url,
                resource_type: files[0]!.type.startsWith("video/") ? "video" : "image",
                alt_text_hi: null,
                caption_hi: null,
                credit: null,
              });
          } catch {
            setError("Uploaded successfully. Select the file from the library to continue.");
            return true;
          }
        }
      }
      setError(errors.join(" · "));
      return done === files.length;
    } finally {
      lock.current = false;
      setPending(false);
      setProgress(0);
    }
  }
  async function saveMetadata() {
    if (!editing || pending) return;
    const credit = mediaRightsLine(rights);
    if (credit.length > 500) {
      setEditError("Shorten the combined credit, source and copyright to 500 characters.");
      return;
    }
    setEditError("");
    if (
      [editing.title, editing.caption_hi, editing.alt_text_hi].some(
        (v) => v?.trim() && !/[ऀ-ॿ]/.test(v),
      )
    ) {
      setEditError("Use Hindi for the image title, caption and alt text.");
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
          credit,
        },
      });
      setEditing(null);
      setSelected([]);
      toast.success("Media details saved.");
      await refresh();
    } catch {
      setEditError("Check the filename and your editing permissions.");
    } finally {
      setPending(false);
    }
  }
  async function replaceFile(data: FormData) {
    if (lock.current || !replacement) return "Wait for the current action to finish.";
    lock.current = true;
    setError("");
    try {
      const result = await replace({ data });
      if (!result.ok) return result.message;
      verification.received(replacement.id, result.version);
      setSelected([]);
      setUnavailable((old) => ({ ...old, [replacement.id]: false }));
      toast.success("Image saved. Existing references now use the new version.");
      return "";
    } finally {
      lock.current = false;
      if (active.current) {
        await refresh();
        verification.start();
      }
    }
  }
  function confirmErase(items: Asset[]) {
    if (busy || !items.length || items.some((a) => !removable(a))) return;
    setRemoval(
      items.map((a) => ({
        id: a.id,
        name: a.filename,
        version: a.version,
        missingOnly: status(a)?.status === "missing",
      })),
    );
  }
  const recordCount = removal.filter((a) => a.missingOnly).length;
  async function erase() {
    if (busy || lock.current || !removal.length) return;
    const chosen = removal;
    lock.current = true;
    setPending(true);
    setError("");
    const failures: string[] = [];
    let reconciled = 0,
      absent = 0;
    try {
      for (const a of chosen) {
        const label = a.name;
        try {
          const result = await remove({
            data: {
              id: a.id,
              confirmed: true,
              missingOnly: a.missingOnly,
              ...(a.version ? { version: a.version } : {}),
            },
          });
          if (!result.ok) failures.push(label + " · " + result.message);
          else if (result.result === "missing") reconciled++;
          else if (result.result === "absent") absent++;
        } catch {
          failures.push(
            label + " · No confirmation received. Refresh the library before trying again.",
          );
        }
      }
      setSelected([]);
      setPage(0);
      await refresh();
      verification.start();
      setRemoval([]);
      if (failures.length) setError(failures.join(" · "));
      if (reconciled)
        toast.success("Already absent from Cloudinary. Library records removed: " + reconciled);
      if (absent) toast.message("Already removed from the library: " + absent);
      const deleted = chosen.length - failures.length - reconciled - absent;
      if (deleted > 0) toast.success(deleted === 1 ? "File deleted." : deleted + " files deleted.");
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  async function open(a: Asset, action: "view" | "pick" | "crop") {
    if (pending || lock.current || (action !== "view" && !canPick(a))) return;
    lock.current = true;
    try {
      if (action === "view" && !canPick(a)) {
        setDetail(a);
        return;
      }
      const { url } = await preview({ data: { id: a.id } });
      if (!active.current) return;
      const asset = { ...a, url };
      if (action === "pick") onSelect?.(asset);
      else if (action === "crop") setCrop(asset);
      else setDetail(asset);
    } catch {
      toast.error("Could not open this file.");
    } finally {
      lock.current = false;
    }
  }
  function controls(a: Asset) {
    const check = status(a);
    const missing = check?.status === "missing";
    const restore = check?.pending
      ? "Resume replacement"
      : missing
        ? "Restore image"
        : "Replace image";
    const canReplace =
      scan.replacementReady &&
      !!check &&
      (check.pending || check.status !== "failed") &&
      a.version > 0;
    return (
      <div className="asset-actions flex flex-wrap items-center gap-1">
        {onSelect && (
          <Button type="button" disabled={busy || !canPick(a)} onClick={() => open(a, "pick")}>
            <Check />
            Select
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          title="Preview"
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
            title="Edit details"
            aria-label="Edit details"
            disabled={busy}
            onClick={() => {
              setEditError("");
              setRights(readMediaRights(a.credit));
              setEditing(a);
            }}
          >
            <Pencil />
          </Button>
        )}
        {a.resource_type === "image" && !videosOnly && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="Crop or resize"
            aria-label="Crop or resize"
            disabled={busy || !canPick(a)}
            onClick={() => open(a, "crop")}
          >
            <Crop />
          </Button>
        )}
        {assets.data?.canDelete && !onSelect && (
          <Button
            type="button"
            variant="ghost"
            size={missing && !a.inUse ? "sm" : "icon"}
            className={missing && !a.inUse ? "asset-delete asset-orphan" : "asset-delete"}
            disabled={busy || !removable(a)}
            title={
              a.inUse
                ? "Protected by an existing reference"
                : !removable(a)
                  ? "Verification required"
                  : missing
                    ? "Delete unused record only"
                    : "Delete file"
            }
            aria-label={missing ? "Delete record" : "Delete file"}
            onClick={() => confirmErase([a])}
          >
            <Trash2 />
            {missing && !a.inUse && <span>Delete record</span>}
          </Button>
        )}
        {assets.data?.canDelete &&
          !onSelect &&
          a.resource_type === "image" &&
          scan.replacementReady && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="asset-swap"
              disabled={busy || !canReplace}
              title={restore}
              aria-label={restore}
              onClick={() =>
                setReplacement({
                  ...a,
                  url: canPick(a) ? a.url : "",
                  mode: check?.pending ? "resume" : missing ? "restore" : "replace",
                })
              }
            >
              <ImageUp />
              {restore}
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
        disabled={!!onSelect && !canPick(a)}
        onClick={() => open(a, onSelect ? "pick" : "view")}
      >
        {!canPick(a) ? (
          <span className="grid justify-items-center gap-1 text-xs text-muted-foreground">
            <ImageOff size={20} aria-hidden />
            {status(a)?.status === "missing"
              ? "File missing"
              : mode === "grid"
                ? "Preview unavailable"
                : "No preview"}
          </span>
        ) : a.resource_type === "image" ? (
          <img
            loading="lazy"
            decoding="async"
            className={
              mode === "grid"
                ? "absolute inset-0 size-full object-cover"
                : "size-full object-contain"
            }
            src={a.url}
            onError={() => failed(a.id)}
            alt={a.alt_text_hi ?? ""}
          />
        ) : (
          <span className="grid gap-1 place-items-center text-xs font-semibold">
            <Film aria-hidden size={22} />
            Video
          </span>
        )}
      </button>
    );
  }
  function summary(a: Asset) {
    return (
      <div className="asset-info min-w-0 text-sm [overflow-wrap:anywhere]">
        <p title={a.title || a.filename} className="font-semibold">
          {a.title || a.filename}
        </p>
        {a.title && (
          <small className="block truncate text-muted-foreground" title={a.filename}>
            {a.filename}
          </small>
        )}
        <div className="asset-meta">
          <span>{Math.ceil(a.bytes / 1024)} KB</span>
          {mode !== "compact" && (
            <time dateTime={a.created_at}>
              {new Date(a.created_at).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </time>
          )}
          <span data-used={a.inUse}>{a.retention || (a.inUse ? "In use" : "No listed use")}</span>
        </div>
        {!onSelect && (
          <CloudStatus
            check={status(a)}
            running={scan.running}
            inUse={a.inUse}
            image={!!assets.data?.canDelete && scan.replacementReady && a.resource_type === "image"}
            broken={!!unavailable[a.id] || !a.url}
          />
        )}
      </div>
    );
  }
  function check(a: Asset) {
    return !onSelect && assets.data?.canDelete ? (
      <input
        type="checkbox"
        aria-label={a.filename + " Select"}
        disabled={!removable(a) || busy}
        checked={selected.some((x) => x.id === a.id)}
        onChange={(e) =>
          setSelected(e.target.checked ? [...selected, a] : selected.filter((x) => x.id !== a.id))
        }
      />
    ) : null;
  }
  const activeFilters = Object.keys(defaults).filter(
    (key) => filters[key as keyof typeof filters] !== defaults[key as keyof typeof defaults],
  ).length;
  const uploadAction = (
    <Button
      className="media-upload"
      type="button"
      disabled={pending}
      onClick={() => input.current?.click()}
    >
      <Upload />
      <span>Upload files</span>
    </Button>
  );
  const limits = [
    ...(!videosOnly ? ["Images up to 10 MB"] : []),
    ...(!imagesOnly ? ["Videos up to 50 MB and 120 seconds"] : []),
  ].join(" · ");
  return (
    <div
      className="media-library min-w-0"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!replacement && !removal.length && !editing && !detail && !crop)
          void upload(Array.from(e.dataTransfer.files));
      }}
    >
      {onSelect ? (
        <div className="media-pick-header">
          <p className="text-sm text-muted-foreground">Drop files here · {limits}</p>
          {uploadAction}
        </div>
      ) : (
        <CMSPageHeader
          icon={Images}
          title="Media library"
          description={"Drag files here to upload · " + limits}
          actions={uploadAction}
        />
      )}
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
      {!onSelect && assets.data && (
        <VerificationPanel
          scan={scan}
          admin={assets.data.canDelete}
          busy={busy}
          run={verifyAll}
          locate={(name) => {
            reset();
            setFilters(defaults);
            setType("all");
            setQ(name.slice(0, 120));
          }}
        />
      )}
      {pending && !editing && !removal.length && (
        <progress
          className="w-full"
          aria-label="Upload progress"
          max="100"
          value={progress || undefined}
        />
      )}
      {error && (
        <p role="alert" className="break-words text-destructive">
          {error}
        </p>
      )}
      <div className="cms-panel asset-filters">
        <div className="asset-toolbar">
          <div className="asset-search relative">
            <Search
              size={17}
              aria-hidden
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
            />
            <Input
              type="search"
              aria-label="Search media"
              maxLength={120}
              className="pl-10"
              placeholder="Search by file, article, ID or tag…"
              value={q}
              onChange={(e) => {
                reset();
                setQ(e.target.value);
              }}
            />
          </div>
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
          <Button
            type="button"
            variant="outline"
            aria-controls={panelId}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <SlidersHorizontal /> Filters{activeFilters > 0 && " (" + activeFilters + ")"}
          </Button>
          <LayoutSwitch label="Media layout" value={mode} onChange={setMode} />
        </div>
        <div hidden={!filtersOpen} id={panelId} className="asset-extra">
          {info.isFetching && <p role="status">Loading filter options…</p>}
          {info.error && (
            <p role="alert">
              Filter options are unavailable.{" "}
              <Button type="button" variant="link" onClick={() => info.refetch()}>
                Retry
              </Button>
            </p>
          )}
          <div className="asset-filter-grid [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1 [&_label]:text-sm">
            <label>
              Article ID
              <Input
                inputMode="numeric"
                value={filters.article}
                onChange={(e) =>
                  filter({ article: e.target.value.replace(/\D/g, "").slice(0, 15) })
                }
              />
            </label>
            <label>
              Category
              <select
                value={filters.category}
                onChange={(e) => filter({ category: e.target.value })}
              >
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
              <select
                value={filters.uploader}
                onChange={(e) => filter({ uploader: e.target.value })}
              >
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
                <option value="false">No listed use</option>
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
        </div>
      </div>
      <div className="asset-bulk">
        <strong className="text-sm">
          {assets.data ? assets.data.count.toLocaleString("en-IN") + " files" : "Files"}
        </strong>
        {assets.data?.canDelete && !onSelect && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || (!selected.length && !rows.some(removable))}
              onClick={() => setSelected(selected.length ? [] : rows.filter(removable))}
            >
              {selected.length ? "Clear selection" : "Select files without listed use"}
            </Button>
            {selected.length > 0 && (
              <Button
                disabled={busy || selected.some((a) => !removable(a))}
                onClick={() => confirmErase(selected)}
              >
                {selected.length} files to delete
              </Button>
            )}
          </div>
        )}
        {assets.data?.canDelete && !onSelect && queue.error && (
          <p role="alert">
            Incomplete deletions could not be checked.{" "}
            <button onClick={() => queue.refetch()}>Retry</button>
          </p>
        )}
        {assets.data?.canDelete && !onSelect && !!queue.data?.length && (
          <details className="asset-queue text-sm">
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
                  onClick={() => setRemoval([{ id: item.id, name: item.name, missingOnly: false }])}
                >
                  {item.legacy ? "Verify and remove" : "Retry deletion"}
                </Button>
              </div>
            ))}
          </details>
        )}
      </div>
      {assets.isPending ? (
        <GridSkeleton />
      ) : assets.error ? (
        <div role="alert">
          Could not load media.<Button onClick={() => assets.refetch()}>Retry</Button>
        </div>
      ) : !rows.length ? (
        <CMSEmptyState title="No files found" description="Change the filters or upload a file." />
      ) : mode === "table" ? (
        <table className="cms-panel w-full table-fixed text-left text-sm">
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
        <div className={mode === "grid" ? "asset-grid" : "grid gap-2"}>
          {rows.map((a) => (
            <article
              key={a.id}
              data-selected={selected.some((item) => item.id === a.id)}
              className={mode === "grid" ? "asset-card" : "asset-row"}
            >
              {check(a)}
              {thumbnail(a)}
              {summary(a)}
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
              {!canPick(detail) ? (
                <p>Preview unavailable. Check the asset in the media library.</p>
              ) : detail.resource_type === "image" ? (
                <img
                  src={detail.url}
                  onError={() => failed(detail.id)}
                  alt={detail.alt_text_hi ?? ""}
                  className="max-h-[50dvh] w-full object-contain"
                />
              ) : (
                <video
                  src={detail.url}
                  onError={() => failed(detail.id)}
                  controls
                  className="w-full"
                />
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
              {onSelect && canPick(detail) && (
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
            <fieldset className="grid min-w-0 gap-4" disabled={pending}>
              {editError && (
                <p role="alert" className="text-sm text-destructive">
                  {editError}
                </p>
              )}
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
              {(["title", "alt_text_hi", "caption_hi"] as const).map((k) => (
                <Label className="grid gap-2" key={k}>
                  {
                    {
                      title: "Image Title",
                      alt_text_hi: "Image Alt Text",
                      caption_hi: "Image Caption",
                    }[k]
                  }
                  <Input
                    lang="hi"
                    placeholder={
                      {
                        title: "तस्वीर का शीर्षक लिखें",
                        caption_hi: "तस्वीर का विवरण लिखें",
                        alt_text_hi: "तस्वीर का वैकल्पिक विवरण लिखें",
                      }[k]
                    }
                    maxLength={k === "title" ? 300 : k === "caption_hi" ? 2000 : 500}
                    value={editing[k] ?? ""}
                    onChange={(e) => setEditing({ ...editing, [k]: e.target.value })}
                  />
                </Label>
              ))}
              <fieldset className="grid gap-3 rounded border p-3">
                <legend className="px-1 font-semibold text-sm">Public attribution</legend>
                {(Object.keys(mediaRightsFields) as (keyof typeof mediaRightsFields)[]).map(
                  (key) => (
                    <Label className="grid gap-2" key={key}>
                      {mediaRightsFields[key]}
                      <Input
                        maxLength={500}
                        value={rights[key]}
                        onChange={(e) => setRights({ ...rights, [key]: e.target.value })}
                      />
                    </Label>
                  ),
                )}
                <small
                  className={
                    mediaRightsLine(rights).length > 500
                      ? "text-destructive"
                      : "text-muted-foreground"
                  }
                >
                  Shown on published stories · {mediaRightsLine(rights).length}/500
                </small>
              </fieldset>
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
            </fieldset>
          )}
        </DialogContent>
      </Dialog>
      {replacement && (
        <ReplaceImageDialog
          target={replacement}
          onClose={() => setReplacement(null)}
          onSave={replaceFile}
        />
      )}
      <Dialog
        open={removal.length > 0}
        onOpenChange={(open) => {
          if (!open && !pending) setRemoval([]);
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>
              {recordCount === removal.length
                ? "Delete missing records?"
                : "Permanently delete media?"}
            </DialogTitle>
          </DialogHeader>
          <ul className="max-h-36 overflow-y-auto rounded-md bg-secondary p-3 text-sm">
            {removal.map((item) => (
              <li key={item.id} className="break-all">
                {item.name} · {item.missingOnly ? "Record only" : "File and record"}
              </li>
            ))}
          </ul>
          {recordCount > 0 && (
            <p className="text-sm">
              Missing files will be rechecked. No original will be deleted for these records.
            </p>
          )}
          {removal.length > recordCount && (
            <p className="text-sm">
              This will permanently remove {removal.length - recordCount} file(s) from Cloudinary
              and the media library. This cannot be undone.
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            Files used by articles, revisions or other records are protected.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setRemoval([])}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => void erase()}
            >
              {pending ? "Removing…" : "Confirm deletion"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {crop && (
        <ImageCrop
          url={crop.url}
          filename={crop.filename}
          onClose={() => setCrop(null)}
          onSave={(file) => upload([file], crop.original_name ?? crop.filename)}
        />
      )}
    </div>
  );
}
