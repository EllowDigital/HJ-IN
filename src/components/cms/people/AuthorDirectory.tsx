import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Users, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TableSkeleton } from "@/components/loading/Loaders";
import { Dialog, DialogTitle, DialogContent } from "@/components/ui/dialog";
import { CMSPageHeader } from "../workspace/WorkspaceUI";
import { MediaPicker } from "../media/MediaPicker";
import { canonicalSlug } from "@/lib/share";
import { authorContributions, directory, saveAuthor } from "@/lib/cms/people.functions";
import { initialAuthor, profile, type AuthorForm, type DirectoryEntry } from "@/lib/cms/people";
import { useWorkspacePreference } from "@/hooks/useWorkspacePreference";
import { storySlug } from "@/lib/cms/slug";
export function AuthorDirectory() {
  const [layout, setLayout] = useWorkspacePreference("view", ["grid", "table"], "grid");
  const [filter, setFilter] = useWorkspacePreference(
    "filter",
    ["all", "active", "inactive"],
    "all",
  );
  const [page, setPage] = useState(0),
    [term, setTerm] = useState(""),
    [q, setQ] = useState("");
  const [edit, setEdit] = useState<DirectoryEntry | AuthorForm | null>(null);
  const [history, setHistory] = useState<DirectoryEntry | null>(null);
  const list = useQuery({
    queryKey: ["directory", q, page, filter],
    queryFn: () => directory({ data: { page, q, filter } }),
  });
  const admin = list.data?.admin;
  return (
    <div className="space-y-4">
      <CMSPageHeader
        icon={Users}
        title={admin ? "Authors" : "My public profile"}
        description="Public bylines and publication history"
        actions={
          admin ? <Button onClick={() => setEdit(initialAuthor)}>New author</Button> : undefined
        }
      />
      {admin && (
        <form
          className="hj-tools cms-panel"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(term);
            setPage(0);
          }}
        >
          <input
            type="search"
            placeholder="Name, slug or designation"
            aria-label="Find authors"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
          <Button variant="outline">Search</Button>
          <select
            aria-label="Author status"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as typeof filter);
              setPage(0);
            }}
          >
            {["all", "active", "inactive"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          {(["grid", "table"] as const).map((k) => (
            <Button
              type="button"
              key={k}
              aria-pressed={layout === k}
              variant={layout === k ? "default" : "outline"}
              onClick={() => setLayout(k)}
            >
              {k === "grid" ? "Grid" : "Table"}
            </Button>
          ))}
        </form>
      )}
      {list.isPending ? (
        <TableSkeleton />
      ) : list.error ? (
        <Button onClick={() => list.refetch()}>Retry loading authors</Button>
      ) : !list.data.rows.length ? (
        <p>{admin ? "No matching authors." : "Ask an administrator to link your byline."}</p>
      ) : (
        <div
          className={
            layout === "grid" ? "grid gap-4 md:grid-cols-2 xl:grid-cols-3" : "cms-panel divide-y"
          }
        >
          {list.data.rows.map((p) => (
            <section
              key={p.id}
              className={
                (layout === "grid"
                  ? "cms-panel grid"
                  : "grid md:grid-cols-[1.4fr_1fr_auto] items-center") +
                " gap-4 p-5 min-w-0 break-words"
              }
            >
              <div className="flex items-center gap-3">
                {p.photo ? (
                  <img
                    src={p.photo}
                    loading="lazy"
                    className="size-14 rounded-full object-cover"
                    alt=""
                  />
                ) : (
                  <span className="size-14 bg-secondary rounded-full grid place-items-center text-xl">
                    {p.name_hi[0]}
                  </span>
                )}
                <div className="min-w-0">
                  <h2 className="font-semibold">
                    {p.name_hi}{" "}
                    {p.verified && (
                      <CheckCircle2
                        aria-label="Verified"
                        size={16}
                        className="inline text-primary"
                      />
                    )}
                  </h2>
                  <p>{p.name_en}</p>
                  <small>
                    {p.designation} · {p.is_active ? "Active" : "Inactive"}
                  </small>
                </div>
              </div>
              <div className="text-sm">
                <strong>{p.total} published</strong>
                <p>Latest · {p.last_date ? new Date(p.last_date).toLocaleDateString() : "—"}</p>
                <small>Joined {new Date(p.created_at).toLocaleDateString()}</small>
              </div>
              <div className="flex flex-wrap gap-2">
                {(admin || p.is_active) && (
                  <Button variant="outline" onClick={() => setEdit(p)}>
                    Edit profile
                  </Button>
                )}
                <Button variant="outline" onClick={() => setHistory(p)}>
                  Credits ({p.total})
                </Button>
                {(p.is_active || p.total > 0) && (
                  <Button asChild variant="ghost">
                    <Link to="/author/$slug" params={{ slug: p.slug }}>
                      Public profile
                    </Link>
                  </Button>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
      {admin && (
        <div className="flex justify-between items-center">
          <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          {list.data?.total} authors
          <Button
            variant="outline"
            disabled={(page + 1) * 24 >= (list.data?.total ?? 0)}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
      {history && <ContributionHistory person={history} close={() => setHistory(null)} />}
      {edit && list.data && (
        <AuthorEditor initial={edit} data={list.data} close={() => setEdit(null)} />
      )}
    </div>
  );
}
function ContributionHistory({ person, close }: { person: DirectoryEntry; close: () => void }) {
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: ["directory", "history", person.id, page],
    queryFn: () => authorContributions({ data: { id: person.id, page } }),
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="max-w-2xl max-h-[85dvh] overflow-y-auto"
        aria-describedby={undefined}
      >
        <DialogTitle>Published credits · {person.name_hi}</DialogTitle>
        <p className="text-muted-foreground text-sm">
          Internal credits are visible here only to the credited staff member and administrators.
        </p>
        {query.isPending ? (
          <TableSkeleton />
        ) : query.error ? (
          <div role="alert">
            Could not load credits.{" "}
            <Button variant="outline" onClick={() => query.refetch()}>
              Retry
            </Button>
          </div>
        ) : !query.data.rows.length ? (
          <p>No published credits on this page.</p>
        ) : (
          <ol className="divide-y">
            {query.data.rows.map((row) => (
              <li key={row.id} className="py-3 space-y-1 break-words">
                <p className="text-xs text-muted-foreground">
                  #{row.article_number} · {row.language === "hi" ? "Hindi" : "English"} ·{" "}
                  {new Date(row.published_at).toLocaleDateString()}
                </p>
                <Link
                  className="font-semibold hover:underline"
                  to="/news/$slug"
                  params={{
                    slug: canonicalSlug({ articleNumber: row.article_number, slug: row.slug }),
                  }}
                >
                  {row.title}
                </Link>
                <p className="text-sm">
                  {[...row.article_authors]
                    .sort((a, b) => a.position - b.position)
                    .map((c) => c.credit + (c.visible ? "" : " (internal)"))
                    .join(" · ")}
                </p>
              </li>
            ))}
          </ol>
        )}
        <div className="flex justify-between items-center">
          <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span aria-live="polite">Page {page + 1}</span>
          <Button variant="outline" disabled={!query.data?.more} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
function AuthorEditor({
  initial,
  data,
  close,
}: {
  initial: AuthorForm | DirectoryEntry;
  data: Awaited<ReturnType<typeof directory>>;
  close: () => void;
}) {
  const [a, set] = useState<AuthorForm>(
    () =>
      ({
        ...Object.fromEntries(
          Object.keys(initialAuthor).map((k) => [k, initial[k as keyof AuthorForm]]),
        ),
      }) as AuthorForm,
  );
  const [links, setLinks] = useState(initial.public_profile.social.join("\n")),
    [preview, setPreview] = useState(false),
    [dest, setDest] = useState("");
  const [photo, setPhoto] = useState("photo" in initial ? initial.photo : null);
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: (values: AuthorForm) => saveAuthor({ data: values }),
    onError: (e) => toast.error(e.message),
    onSuccess: async () => {
      close();
      toast.success("Author saved.");
      await Promise.all(
        ["directory", "article-options", "story", "published-news"].map((k) =>
          cache.invalidateQueries({ queryKey: [k] }),
        ),
      );
    },
  });
  function update(merge = false) {
    const input = profile.safeParse({
      ...a,
      ...(merge ? { merge: dest } : {}),
      public_profile: {
        ...a.public_profile,
        social: links
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
      },
    });
    if (!input.success) {
      toast.error(
        "Check " + input.error.issues[0]?.path.join(" · ") + ". " + input.error.issues[0]?.message,
      );
      return;
    }
    if (
      merge &&
      !window.confirm(
        "Redirect this byline to the selected profile and deactivate the original? Old credits are retained.",
      )
    )
      return;
    if (
      !merge &&
      initial.is_active &&
      !a.is_active &&
      !window.confirm("Deactivate this author? Published credits will remain.")
    )
      return;
    save.mutate(input.data);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[90dvh] max-w-3xl overflow-y-auto"
      >
        <DialogTitle>{a.id ? "Edit profile" : "New author"}</DialogTitle>
        <form
          className="hj-form"
          onSubmit={(e) => {
            e.preventDefault();
            update();
          }}
        >
          {a.id && <small className="break-all">Author ID · {a.id}</small>}
          {preview ? (
            <div className="space-y-3">
              {photo && <img alt="" src={photo} className="size-20 rounded-full object-cover" />}
              <h2 className="text-xl font-semibold">
                {a.name_hi} · {a.name_en}
              </h2>
              <p>
                {a.designation} · {a.public_profile.intro}
              </p>
              <p>{a.bio_hi}</p>
              <p>{a.bio_en}</p>
              {a.show_email && <p>{a.email}</p>}
            </div>
          ) : (
            <>
              <div className="grid sm:grid-cols-2 gap-3">
                {(["name_hi", "name_en", "slug", "designation"] as const).map((k, i) => (
                  <label key={k}>
                    {["Hindi name", "English name", "Profile slug", "Designation"][i]}
                    <input
                      disabled={!data.admin}
                      required={k !== "designation"}
                      value={a[k]}
                      onChange={(e) =>
                        set({
                          ...a,
                          [k]: e.target.value,
                          ...(k === "name_en" &&
                          !a.id &&
                          (!a.slug || a.slug === storySlug(a.name_en))
                            ? { slug: storySlug(e.target.value) }
                            : {}),
                        })
                      }
                    />
                  </label>
                ))}
                {data.admin && (
                  <label>
                    Linked account
                    <select
                      value={a.profile_id ?? ""}
                      onChange={(e) => set({ ...a, profile_id: e.target.value || null })}
                    >
                      <option value="">External / agency</option>
                      {data.staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.full_name} · {s.role}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Contact email
                  <input
                    type="email"
                    value={a.email}
                    onChange={(e) => set({ ...a, email: e.target.value })}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={a.show_email}
                    onChange={(e) => set({ ...a, show_email: e.target.checked })}
                  />{" "}
                  Display email publicly
                </label>
                {data.admin && (
                  <div className="flex gap-3">
                    {(["is_active", "verified"] as const).map((k) => (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={a[k]}
                          onChange={(e) => set({ ...a, [k]: e.target.checked })}
                        />{" "}
                        {k === "verified" ? "Verified" : "Active"}
                      </label>
                    ))}
                  </div>
                )}
                {(
                  ["intro", "expertise", "beats", "languages", "state", "district", "city"] as const
                ).map((k) => (
                  <label key={k} className="capitalize">
                    {k}
                    <input
                      value={a.public_profile[k]}
                      onChange={(e) =>
                        set({ ...a, public_profile: { ...a.public_profile, [k]: e.target.value } })
                      }
                    />
                  </label>
                ))}
                <MediaPicker
                  label="Portrait"
                  value={a.avatar_media_id}
                  onChange={(m) => {
                    setPhoto(m?.url ?? null);
                    set({ ...a, avatar_media_id: m?.id ?? null });
                  }}
                />
                {(["bio_hi", "bio_en"] as const).map((k) => (
                  <label key={k}>
                    Biography · {k === "bio_hi" ? "Hindi" : "English"}
                    <textarea
                      rows={4}
                      value={a[k]}
                      onChange={(e) => set({ ...a, [k]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <label>
                Social links · one HTTPS URL per line
                <textarea value={links} onChange={(e) => setLinks(e.target.value)} />
              </label>
              {a.id && data.admin && !a.profile_id && (
                <details>
                  <summary>Merge an external profile</summary>
                  <label>
                    Destination author ID
                    <input value={dest} onChange={(e) => setDest(e.target.value.trim())} />
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!dest || save.isPending}
                    onClick={() => update(true)}
                  >
                    Merge into this author
                  </Button>
                </details>
              )}
            </>
          )}
          <div className="flex gap-2 flex-wrap">
            <Button type="button" variant="outline" onClick={() => setPreview(!preview)}>
              {preview ? "Edit" : "Preview"}
            </Button>
            <Button disabled={save.isPending}>Save profile</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
