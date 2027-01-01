import { PlanningCalendar } from "./PlanningCalendar";
import { useState } from "react";
import { Link, useBlocker } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, Clock, Lock, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TableSkeleton } from "@/components/loading/Loaders";
import { CMSPageHeader } from "../workspace/WorkspaceUI";
import { deskList, deskStory, workflow, stageCounts } from "@/lib/cms/desk.functions";
import { type Stage, stages } from "@/lib/cms/desk";
import {
  dashboardTitles,
  dashboardStages,
  roleLabels,
  isReviewer,
  canAdminister,
} from "@/lib/cms/permissions";
import { useWorkspacePreference } from "@/hooks/useWorkspacePreference";
import { localDateTime } from "@/lib/cms/listing";
import type { getStaffAccess } from "@/lib/cms/access.functions";
import { notifyPublicationChange } from "@/lib/public-cache";
const date = (d: string | null) =>
  d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
const label = (s: string) => s.replaceAll("_", " ");
type Access = Awaited<ReturnType<typeof getStaffAccess>>;
export default function ReviewQueue({ compact = false }: { compact?: boolean }) {
  const [stage, setStage] = useWorkspacePreference("stage", ["all", ...stages], "all");
  const [scope, setScope] = useWorkspacePreference(
    "scope",
    ["all", "writing", "reviewing", "approved", "published"],
    "all",
  );
  const [size, setSize] = useWorkspacePreference("size", ["10", "20", "50"], "20");
  const [order, setOrder] = useWorkspacePreference(
    "order",
    ["deadline", "updated_at", "release_at"],
    "updated_at",
  );
  const [columns, setColumns] = useWorkspacePreference("columns", ["full", "essential"], "full");
  const [page, setPage] = useState(0),
    [term, setTerm] = useState(""),
    [q, setQ] = useState("");
  const data = {
    ...(stage === "all" ? {} : { stage: stage as Stage }),
    scope,
    size: (compact ? 10 : Number(size)) as 10 | 20 | 50,
    page,
    q,
    order,
  };
  const counts = useQuery({
    queryKey: ["desk", "counts"],
    queryFn: () => stageCounts(),
    enabled: compact,
  });
  const result = useQuery({ queryKey: ["desk", data], queryFn: () => deskList({ data }) });
  return (
    <section className="space-y-4 mb-6">
      <CMSPageHeader
        icon={ClipboardCheck}
        title={
          compact && result.data
            ? dashboardTitles[result.data.role]
            : compact
              ? "My newsroom"
              : "Review desk"
        }
        description={
          result.data
            ? roleLabels[result.data.role] + " · " + result.data.total + " matching stories"
            : "Assignments, deadlines and decisions"
        }
      />
      {compact && counts.error && (
        <Button variant="outline" onClick={() => counts.refetch()}>
          Reload stage counts
        </Button>
      )}
      {compact && counts.data && result.data && (
        <div
          aria-label="All accessible stories by stage"
          className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3"
        >
          {dashboardStages(result.data.role).map((k) => (
            <button
              key={k}
              aria-pressed={stage === k && scope === "all"}
              onClick={() => {
                setStage(stage === k && scope === "all" ? "all" : k);
                setScope("all");
                setPage(0);
                setQ("");
                setTerm("");
              }}
              className="cms-panel text-left p-3 hover:border-primary aria-pressed:ring-2 ring-primary"
            >
              <span className="text-sm capitalize text-muted-foreground">{label(k)}</span>
              <strong className="block text-xl">{counts.data[k] ?? 0}</strong>
            </button>
          ))}
        </div>
      )}
      {result.data &&
        (canAdminister(result.data.role) || result.data.role === "managing_editor") && (
          <PlanningCalendar />
        )}
      <div className="cms-panel overflow-hidden">
        <form
          className="hj-tools"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(0);
            setQ(term);
          }}
        >
          <input
            type="search"
            placeholder="Headline or #number"
            aria-label="Find stories"
            maxLength={90}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
          <Button variant="outline">Search</Button>
          <select
            aria-label="My assignments"
            value={scope}
            onChange={(e) => {
              setScope(e.target.value as typeof scope);
              setPage(0);
            }}
          >
            <option value="all">All accessible stories</option>
            <option value="writing">My writing assignments</option>
            {result.data && isReviewer(result.data.role) && (
              <>
                <option value="reviewing">Assigned to me for review</option>
                <option value="approved">Approved by me</option>
                <option value="published">Published by me</option>
              </>
            )}
          </select>
          <select
            aria-label="Stage"
            value={stage}
            onChange={(e) => {
              setStage(e.target.value as typeof stage);
              setPage(0);
            }}
          >
            <option value="all">All stages</option>
            {stages.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
          <select
            aria-label="Sort"
            value={order}
            onChange={(e) => {
              setOrder(e.target.value as typeof order);
              setPage(0);
            }}
          >
            <option value="updated_at">Last updated</option>
            <option value="deadline">Deadline</option>
            <option value="release_at">Publication time</option>
          </select>
          {!compact && (
            <>
              <select
                aria-label="Page size"
                value={size}
                onChange={(e) => {
                  setSize(e.target.value as typeof size);
                  setPage(0);
                }}
              >
                {[10, 20, 50].map((n) => (
                  <option key={n} value={n}>
                    {n} per page
                  </option>
                ))}
              </select>
              <label>
                <input
                  type="checkbox"
                  checked={columns === "full"}
                  onChange={() => setColumns(columns === "full" ? "essential" : "full")}
                />{" "}
                Dates & priority
              </label>
            </>
          )}
        </form>
        {result.isPending ? (
          <TableSkeleton />
        ) : result.error ? (
          <Button variant="outline" onClick={() => result.refetch()}>
            Retry loading stories
          </Button>
        ) : !result.data.rows.length ? (
          <p className="p-6">No assignments match this view.</p>
        ) : (
          result.data.rows.map((t) => (
            <Link
              key={t.article_id}
              className="hj-task"
              to="/admin/desk"
              search={{ story: t.article_id }}
            >
              <small>
                #{t.articles.article_number} · {t.articles.language.toUpperCase()}
              </small>
              <strong>{t.articles.title}</strong>
              <span className="capitalize text-primary font-medium">{label(t.stage)}</span>
              {columns === "full" && (
                <small>
                  <Clock className="inline size-4" /> {date(t.release_at ?? t.deadline)} ·{" "}
                  {t.priority}
                </small>
              )}
            </Link>
          ))
        )}
        <div className="hj-tools justify-between">
          <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span>Page {page + 1}</span>
          <Button
            variant="outline"
            disabled={(page + 1) * data.size >= (result.data?.total ?? 0)}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </section>
  );
}
type Input = Parameters<typeof workflow>[0]["data"];
type Snapshot = Awaited<ReturnType<typeof deskStory>>;
export function ReviewStory({ id, access }: { id: string; access: Access }) {
  return <ReviewWork key={access.profile.id + ":" + id} id={id} access={access} />;
}
function ReviewWork({ id, access }: { id: string; access: Access }) {
  const [note, setNote] = useState("");
  const [privateNote, setPrivateNote] = useState("");
  const [schedule, setSchedule] = useState("");
  const dirty = !!(note.trim() || privateNote.trim());
  useBlocker({
    shouldBlockFn: () => dirty && !window.confirm("Discard unsent editorial notes?"),
    enableBeforeUnload: dirty,
  });
  const [page, setPage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const q = useQuery({
    queryKey: ["desk", id, page, historyPage],
    queryFn: () => deskStory({ data: { id, page, historyPage } }),
    refetchOnWindowFocus: false,
  });
  return (
    <div className="space-y-4">
      <Link to="/admin/desk" search={{}} className="inline-flex items-center gap-2 font-semibold">
        <ArrowLeft size={16} /> Review desk
      </Link>
      {q.isPending ? (
        <TableSkeleton />
      ) : q.error ? (
        <p role="alert">
          Story unavailable. Check your assignment.{" "}
          <Button variant="outline" onClick={() => q.refetch()}>
            Retry
          </Button>
        </p>
      ) : (
        <Case
          key={q.data.task.updated_at}
          item={q.data}
          access={access}
          draft={{ note, setNote, privateNote, setPrivateNote, schedule, setSchedule }}
          page={page}
          setPage={setPage}
          historyPage={historyPage}
          setHistoryPage={setHistoryPage}
        />
      )}
    </div>
  );
}
function Case({
  draft,
  item,
  access,
  page,
  setPage,
  historyPage,
  setHistoryPage,
}: {
  item: Snapshot;
  draft: {
    note: string;
    setNote: (v: string) => void;
    privateNote: string;
    setPrivateNote: (v: string) => void;
    schedule: string;
    setSchedule: (v: string) => void;
  };
  access: Access;
  page: number;
  setPage: (n: number) => void;
  historyPage: number;
  setHistoryPage: (n: number) => void;
}) {
  const { task: t, manager, reviewer, article: a, people, versions } = item;
  const { note, setNote, privateNote, setPrivateNote, schedule, setSchedule } = draft;
  const [compare, setCompare] = useState(0);
  const cache = useQueryClient();
  const change = useMutation({
    mutationFn: (data: Input) => workflow({ data }),
    onSuccess: async (_, data) => {
      if (data.action === "note") setPrivateNote("");
      else if (data.note) setNote("");
      if (data.action === "schedule") setSchedule("");
      setHistoryPage(0);
      toast.success("Recorded · " + label(data.action));
      if (["unpublish", "publish", "archive"].includes(data.action)) notifyPublicationChange();
      await Promise.all(
        [
          "desk",
          "editor-feedback",
          "staff-access",
          "cms-dashboard",
          "directory",
          "cms-records",
          "editorial-article",
          "story",
          "published-news",
          "published-list",
        ].map((k) => cache.invalidateQueries({ queryKey: [k] })),
      );
    },
    onError: (e) => toast.error(e.message),
  });
  const name = (id: string | null) =>
    id
      ? people.find((p) => p.id === id)?.full_name ||
        item.previousStaff?.find((p) => p.id === id)?.full_name ||
        "Former staff member"
      : "Unassigned";
  const locked = !!t.lock_until && Date.parse(t.lock_until) > Date.now();
  const user = access.profile.id,
    admin = canAdminister(access.role),
    can = (right: string) => access.permissions.includes(right);
  const reviewing = t.stage === "under_review" && reviewer;
  const mayPublish =
    reviewer &&
    can("publish") &&
    !!t.revision &&
    !["published", "scheduled", "archived"].includes(t.stage) &&
    (admin || t.stage === "approved");
  function send(action: Input["action"], more: Partial<Input> = {}) {
    // Reserving a lock, checking facts and changing assignments do not post unfinished feedback.
    const message =
      action === "note"
        ? privateNote
        : ["lock", "unlock", "assign", "review", "check", "restore"].includes(action)
          ? ""
          : note;
    if (
      (["changes", "reject", "comment", "note", "request", "unpublish", "archive"].includes(
        action,
      ) ||
        (["publish", "schedule"].includes(action) && t.stage !== "approved")) &&
      !message.trim()
    ) {
      toast.error("Add feedback or a reason first.");
      return;
    }
    if (
      ["unpublish", "archive", "publish", "schedule", "reject", "restore", "withdraw"].includes(
        action,
      ) &&
      !window.confirm(label(action) + " article #" + a.article_number + "?")
    )
      return;
    change.mutate({
      action,
      id: t.article_id,
      expected_updated_at: t.updated_at,
      note: message,
      ...more,
    });
  }
  const button = (action: Input["action"], text: string, disabled = false) => (
    <Button
      type="button"
      variant={["approve", "publish", "review"].includes(action) ? "default" : "outline"}
      disabled={change.isPending || disabled}
      onClick={() => send(action)}
    >
      {text}
    </Button>
  );
  const previous = versions.find((v) => v.revision === compare);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold capitalize">
          #{a.article_number} · {label(t.stage)} · v{t.revision}
        </h1>
        <Button asChild>
          <Link to="/admin/articles/$id/edit" params={{ id: t.article_id }}>
            Open editor
          </Link>
        </Button>
      </div>
      <div className="hj-split">
        <div className="space-y-4 min-w-0">
          <section className="cms-panel p-5 space-y-3">
            <div className="flex gap-3 flex-wrap text-sm">
              <span>
                {a.language.toUpperCase()} · {t.priority} priority
              </span>
              <span>Due {date(t.deadline)}</span>
              {t.release_at && <strong>Scheduled {date(t.release_at)}</strong>}
            </div>
            <h2 className="text-2xl font-bold">{a.title}</h2>
            <p>
              {item.credits
                .map((c) => c.name + " (" + c.kind + (c.visible ? "" : ", internal") + ")")
                .join(" · ") || "No credits"}
            </p>
            <div className="max-h-[48vh] overflow-auto leading-8 whitespace-pre-wrap">
              {a.text || "Open the editor to inspect media."}
            </div>
            {(a.source || a.references) && (
              <p className="border-t pt-3 text-sm">
                Sources · {a.source} {a.references}
              </p>
            )}
          </section>
          <details className="cms-panel p-4">
            <summary>Compare & restore revisions</summary>
            <div className="hj-form mt-3">
              <select
                aria-label="Earlier revision"
                value={compare}
                onChange={(e) => setCompare(Number(e.target.value))}
              >
                <option value={0}>Choose a version</option>
                {versions.map((v) => (
                  <option key={v.revision} value={v.revision}>
                    v{v.revision} · {date(v.date)} · {name(v.actor)}
                  </option>
                ))}
              </select>
              {previous && (
                <>
                  <div className="grid sm:grid-cols-2 gap-4 max-h-80 overflow-auto">
                    <div>
                      <strong>
                        v{previous.revision} · {previous.title}
                      </strong>
                      <p>{previous.text}</p>
                    </div>
                    <div>
                      <strong>Current · {a.title}</strong>
                      <p>{a.text}</p>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    disabled={
                      change.isPending ||
                      previous.revision === t.revision ||
                      t.stage === "scheduled"
                    }
                    onClick={() => send("restore", { revision: previous.revision })}
                  >
                    Restore as working draft
                  </Button>
                </>
              )}
              <div className="flex justify-between">
                <Button variant="ghost" disabled={!page} onClick={() => setPage(page - 1)}>
                  Newer
                </Button>
                <Button variant="ghost" disabled={!item.more} onClick={() => setPage(page + 1)}>
                  Older
                </Button>
              </div>
            </div>
          </details>
          <section className="cms-panel p-4">
            <h2 className="font-bold">Feedback & decisions</h2>
            {item.history.map((h) => (
              <div className="border-b py-3 last:border-0" key={h.id}>
                <strong className="capitalize">
                  {h.kind === "note" ? "Private note" : label(h.kind)}
                </strong>{" "}
                · {h.actor ? name(h.actor) : "System"} · v{h.revision}{" "}
                <small>{date(h.created_at)}</small>
                {h.note && <p className="whitespace-pre-wrap">{h.note}</p>}
              </div>
            ))}
            {(historyPage > 0 || item.olderEvents) && (
              <div className="flex flex-wrap justify-between gap-1">
                <Button
                  variant="ghost"
                  disabled={!historyPage}
                  onClick={() => setHistoryPage(historyPage - 1)}
                >
                  Newer events
                </Button>
                <Button
                  variant="ghost"
                  disabled={!item.olderEvents}
                  onClick={() => setHistoryPage(historyPage + 1)}
                >
                  Older events
                </Button>
              </div>
            )}
          </section>
        </div>
        <aside className="space-y-4 min-w-0">
          <div className="cms-panel p-4 hj-form">
            <h2 className="font-bold">Assignment</h2>
            <p>
              Created by · {name(a.created_by)}
              <br />
              Writer · {name(t.writer)}
              <br />
              Reviewer · {name(t.reviewer)}
              {[
                ["Last edit", item.lastEditor],
                ["Reviewed", t.reviewed_by],
                ["Approved", t.approved_by],
                ["Published", t.published_by],
              ].map(
                ([label, id]) =>
                  id && (
                    <span key={label} className="block">
                      {label} · {name(id)}
                    </span>
                  ),
              )}
            </p>
            {manager && (
              <details>
                <summary>Edit assignment</summary>
                <form
                  className="hj-form mt-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    send("assign", {
                      writer: String(f.get("writer")),
                      reviewer: String(f.get("reviewer")) || null,
                      priority: f.get("priority") as Input["priority"],
                      deadline: f.get("deadline")
                        ? new Date(String(f.get("deadline"))).toISOString()
                        : null,
                    });
                  }}
                >
                  {(["writer", "reviewer"] as const).map((k) => (
                    <label className="capitalize" key={k}>
                      {k}
                      <select name={k} defaultValue={t[k] ?? ""} required={k === "writer"}>
                        <option value="">Unassigned</option>
                        {people
                          .filter((p) => k === "writer" || isReviewer(p.role))
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.full_name}
                            </option>
                          ))}
                      </select>
                    </label>
                  ))}
                  <label>
                    Priority
                    <select name="priority" defaultValue={t.priority}>
                      {["low", "normal", "high", "urgent"].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Deadline
                    <input
                      name="deadline"
                      type="datetime-local"
                      defaultValue={localDateTime(t.deadline)}
                    />
                  </label>
                  <Button disabled={change.isPending}>Save assignment</Button>
                </form>
              </details>
            )}
            {locked ? (
              <span>
                <Lock size={14} className="inline" /> {name(t.lock_owner)} until{" "}
                {date(t.lock_until)}
              </span>
            ) : null}
            {locked
              ? t.lock_owner === user && button("unlock", "Release lock")
              : button("lock", "Reserve editing for 10 minutes")}
          </div>
          <section className="cms-panel p-4 hj-form">
            <h2 className="font-bold">Editorial actions</h2>
            {reviewer && (
              <details className="rounded border p-3">
                <summary className="cursor-pointer font-semibold">Private reviewer note</summary>
                <label className="mt-2 grid gap-1">
                  Visible to reviewers and newsroom managers
                  <textarea
                    rows={3}
                    maxLength={3000}
                    value={privateNote}
                    disabled={change.isPending}
                    onChange={(e) => setPrivateNote(e.target.value)}
                  />
                </label>
                {button("note", "Save private note", !privateNote.trim())}
              </details>
            )}
            <label>
              Feedback or override reason
              <textarea
                rows={3}
                maxLength={3000}
                value={note}
                disabled={change.isPending}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              {button("comment", "Comment")}
              {button("request", "Request collaborator")}
              {reviewer &&
                ["submitted", "resubmitted", "on_hold"].includes(t.stage) &&
                button("review", "Start review")}
              {reviewer &&
                ["submitted", "resubmitted", "under_review"].includes(t.stage) &&
                button("hold", "Put on hold")}
              {reviewing && (
                <>
                  {button("check", t.checked ? "Facts checked" : "Mark facts checked", t.checked)}
                  {button("changes", "Request changes")}
                  {can("reject") && button("reject", "Reject")}
                  {can("approve") &&
                    button(
                      "approve",
                      "Approve v" + t.revision,
                      !t.checked ||
                        item.self ||
                        !t.revision ||
                        versions.some((v) => v.revision === t.revision && v.actor === user),
                    )}
                </>
              )}
              {(manager || t.writer === user) &&
                [
                  "submitted",
                  "under_review",
                  "approved",
                  "resubmitted",
                  "scheduled",
                  "on_hold",
                ].includes(t.stage) &&
                button("withdraw", "Withdraw")}
              {admin && a.status === "published" && button("unpublish", "Unpublish")}
              {admin && t.stage !== "archived" && button("archive", "Archive")}
            </div>
            {mayPublish && (
              <>
                {t.stage !== "approved" && (
                  <p className="text-primary">Approval override requires a recorded reason.</p>
                )}
                {button("publish", "Publish v" + t.revision)}
                {can("schedule") && (
                  <>
                    <label>
                      Schedule in local time
                      <input
                        type="datetime-local"
                        value={schedule}
                        onChange={(e) => setSchedule(e.target.value)}
                      />
                    </label>
                    <Button
                      variant="outline"
                      disabled={change.isPending || !(Date.parse(schedule) > Date.now())}
                      onClick={() =>
                        send("schedule", { release_at: new Date(schedule).toISOString() })
                      }
                    >
                      Schedule publication
                    </Button>
                  </>
                )}
              </>
            )}
            {change.error && <p role="alert">{change.error.message}</p>}
          </section>
        </aside>
      </div>
    </>
  );
}
