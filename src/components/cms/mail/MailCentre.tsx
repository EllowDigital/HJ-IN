import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Mail as MailIcon, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { CMSPageHeader } from "../workspace/WorkspaceUI";
import { TableSkeleton } from "@/components/loading/Loaders";
import { useWorkspacePreference } from "@/hooks/useWorkspacePreference";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  mailbox,
  readMail,
  mailOperation,
  subscriberList,
  importSubscribers,
} from "@/lib/cms/mail.functions";
import { addresses, type Mail } from "@/lib/cms/mail";
import { Composer } from "./Composer";
const folders = [
  "all",
  "draft",
  "scheduled",
  "sent",
  "failed",
  "campaigns",
  "template",
  "archived",
  "subscribers",
] as const;
const stamp = (s: string) =>
  new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
export function MailCentre() {
  const [folder, select] = useWorkspacePreference("folder", folders, "all");
  const [term, setTerm] = useState(""),
    [page, setPage] = useState(0),
    [id, setId] = useState(""),
    [compose, setCompose] = useState<Mail | null | false>(false);
  const q = useDebouncedValue(term, 300);
  const input = { page, q, folder: folder === "subscribers" ? ("all" as const) : folder };
  const box = useQuery({
    queryKey: ["mail", input],
    queryFn: () => mailbox({ data: input }),
    refetchInterval: 60000,
  });
  const counts = box.data?.counts;
  return (
    <div className="space-y-4">
      <CMSPageHeader
        title="Mailing centre"
        description="Correspondence, campaigns and subscriber consent"
        icon={MailIcon}
        actions={
          <Button disabled={!box.data} onClick={() => setCompose(null)}>
            <Plus /> Compose
          </Button>
        }
      />
      {box.error ? (
        <Button variant="outline" onClick={() => box.refetch()}>
          Retry mailbox
        </Button>
      ) : !box.data || !counts ? (
        <TableSkeleton />
      ) : (
        <>
          {!box.data.ready && (
            <p className="rounded-lg border bg-background p-3 text-sm" role="status">
              Delivery is off. Drafts, template versions and previews are available. Configure and
              verify Resend before sending.
            </p>
          )}
          <div className="cms-panel grid grid-cols-3 lg:grid-cols-5 xl:grid-cols-10 divide-x">
            {[
              "total",
              "sent",
              "delivered",
              "pending",
              "scheduled",
              "sending",
              "failed",
              "bounced",
              "complained",
              "skipped",
            ].map((k) => (
              <div key={k} className="p-3 min-w-0 break-words">
                <small className="capitalize text-muted-foreground">{k}</small>
                <p className="font-bold text-xl">
                  {k === "total"
                    ? Object.values(counts).reduce((a, b) => a + b, 0)
                    : (counts[k] ?? 0)}
                </p>
              </div>
            ))}
          </div>
          <div className="grid lg:grid-cols-[11rem_minmax(0,1fr)] gap-4">
            <nav
              aria-label="Mail folders"
              className="cms-panel self-start p-2 flex flex-wrap lg:flex-col gap-1"
            >
              {folders.map((f) => (
                <Button
                  className="capitalize justify-start"
                  key={f}
                  variant={folder === f ? "default" : "ghost"}
                  aria-pressed={folder === f}
                  onClick={() => {
                    select(f);
                    setTerm("");
                    setPage(0);
                  }}
                >
                  {f === "all"
                    ? "All messages"
                    : f === "template"
                      ? "Templates"
                      : f === "draft"
                        ? "Drafts"
                        : f}
                </Button>
              ))}
            </nav>
            <section className="cms-panel min-w-0">
              <div className="hj-tools">
                <input
                  type="search"
                  aria-label="Search"
                  placeholder={
                    folder === "subscribers" ? "Search email addresses" : "Search subjects"
                  }
                  value={term}
                  maxLength={100}
                  onChange={(e) => {
                    setTerm(e.target.value);
                    setPage(0);
                  }}
                />
                <Button variant="outline" onClick={() => box.refetch()}>
                  Refresh
                </Button>
              </div>
              {folder === "subscribers" ? (
                <Subscribers marketing={box.data.marketing} q={q} />
              ) : (
                <>
                  {!box.data.rows.length && <p className="p-6">No messages in this view.</p>}
                  {box.data.rows.map((m) => (
                    <button
                      className="hj-task w-full text-left"
                      key={m.id}
                      onClick={() => setId(m.id)}
                    >
                      <small className="capitalize">
                        {m.kind} · {m.lang}
                      </small>
                      <strong>{m.subject}</strong>
                      <span className="capitalize">
                        {m.state === "queued" && m.send_at && Date.parse(m.send_at) > Date.now()
                          ? "scheduled"
                          : m.state === "queued"
                            ? "View delivery"
                            : m.state}
                      </span>
                      <small>{stamp(m.send_at ?? m.updated_at)}</small>
                    </button>
                  ))}
                  <Pager page={page} setPage={setPage} size={20} count={box.data.total} />
                </>
              )}
            </section>
          </div>
          {id && (
            <Dialog
              open
              onOpenChange={(open) => {
                if (!open) setId("");
              }}
            >
              <DialogContent
                className="max-h-[86dvh] max-w-3xl overflow-y-auto"
                aria-describedby={undefined}
              >
                <DialogTitle>Message details</DialogTitle>
                <Message
                  id={id}
                  close={() => setId("")}
                  edit={(m) => {
                    setId("");
                    setCompose(m);
                  }}
                />
              </DialogContent>
            </Dialog>
          )}
          {compose !== false && (
            <Composer current={compose} options={box.data} close={() => setCompose(false)} />
          )}
        </>
      )}
    </div>
  );
}
function Pager({
  page,
  setPage,
  size,
  count,
}: {
  page: number;
  setPage: (n: number) => void;
  size: number;
  count: number;
}) {
  return (
    <div className="hj-tools justify-between">
      <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
        Previous
      </Button>
      <span>
        {count} records · page {page + 1}
      </span>
      <Button
        variant="outline"
        disabled={(page + 1) * size >= count}
        onClick={() => setPage(page + 1)}
      >
        Next
      </Button>
    </div>
  );
}
function Message({ id, edit, close }: { id: string; edit: (m: Mail) => void; close: () => void }) {
  const [page, setPage] = useState(0);
  const cache = useQueryClient();
  const item = useQuery({
    queryKey: ["mail-detail", id, page],
    queryFn: () => readMail({ data: { id, page } }),
  });
  const operation = useMutation({
    mutationFn: (data: Parameters<typeof mailOperation>[0]["data"]) => mailOperation({ data }),
    onSuccess: async (_, d) => {
      await cache.invalidateQueries({ queryKey: ["mail"] });
      await cache.invalidateQueries({ queryKey: ["mail-detail"] });
      if (d.action === "archive") close();
      toast.success(d.action === "archive" ? "Archived." : "Queued for retry.");
    },
    onError: (e) => toast.error(e.message),
  });
  if (!item.data) return item.error ? <p role="alert">Message unavailable.</p> : <TableSkeleton />;
  const { message: m, rows, events, total, stats } = item.data;
  return (
    <>
      <h2 className="font-bold text-xl break-words">{m.subject}</h2>
      <small>
        {m.kind} · {stamp(m.updated_at)} · {total} deliveries
      </small>
      {total > 0 && (
        <section className="rounded-md bg-secondary p-3 text-sm space-y-1">
          <strong>Delivery report</strong>
          <p>
            {stats.delivered} delivered · {stats.failed} failed, bounced or complained
          </p>
          <p>
            Unique deliveries with recorded events · {stats.opens} opened · {stats.clicks} clicked
          </p>
          <p className="text-muted-foreground">
            Opens and clicks depend on provider tracking and may be automated.
          </p>
        </section>
      )}
      {m.content.to && (
        <div className="text-sm break-all">
          {(["to", "cc", "bcc"] as const).map((k) =>
            m.content[k].length ? (
              <p key={k}>
                {k.toUpperCase()} · {m.content[k].join(", ")}
              </p>
            ) : null,
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {m.content.body && (
          <Button variant="outline" onClick={() => edit(m)}>
            {m.state === "draft"
              ? "Edit draft"
              : m.kind === "template"
                ? "Use this version"
                : "Preview or copy"}
          </Button>
        )}
        {m.state !== "archived" && (
          <Button
            disabled={operation.isPending}
            variant="outline"
            onClick={() => {
              if (window.confirm("Archive this message and stop unclaimed deliveries?"))
                operation.mutate({ action: "archive", id });
            }}
          >
            Archive
          </Button>
        )}
      </div>
      {rows.map((d) => (
        <div key={d.id} className="border-t py-3 text-sm break-words">
          <strong>{d.recipient}</strong> · {d.status} · {stamp(d.updated_at)}{" "}
          {d.error && <p>{d.error}</p>}
          {d.status === "failed" &&
            !d.provider_id &&
            d.started_at &&
            Date.now() - Date.parse(d.started_at) < 22 * 3600000 &&
            m.state === "queued" && (
              <Button
                variant="outline"
                size="sm"
                disabled={operation.isPending}
                onClick={() => operation.mutate({ action: "retry", id: d.id })}
              >
                Retry
              </Button>
            )}
          {events
            .filter((e) => e.delivery === d.id)
            .map((e, i) => (
              <div key={i}>
                {e.kind} · {stamp(e.created_at)}
              </div>
            ))}
        </div>
      ))}
      {total > 25 && <Pager page={page} setPage={setPage} count={total} size={25} />}
    </>
  );
}
function Subscribers({ q, marketing }: { q: string; marketing: boolean }) {
  const [page, setPage] = useState(0),
    [filter, setFilter] = useState<Parameters<typeof subscriberList>[0]["data"]["filter"]>("all");
  const [raw, setRaw] = useState(""),
    [lang, setLang] = useState<"hi" | "en">("hi"),
    [consent, setConsent] = useState(false);
  const list = useQuery({
    queryKey: ["subscribers", page, filter, q],
    queryFn: () => subscriberList({ data: { page, filter, q } }),
  });
  const add = useMutation({
    mutationFn: () => importSubscribers({ data: { emails: addresses(raw), lang, consent: true } }),
    onSuccess: async (result) => {
      setRaw("");
      setConsent(false);
      await list.refetch();
      toast.success(
        result.processed +
          " processed · " +
          result.failures +
          " errors. Only confirmed subscribers receive campaigns.",
      );
    },
    onError: () => toast.error("Check addresses and delivery settings."),
  });
  function download() {
    if (!list.data) return;
    const csv = [
      "email,language,status",
      ...list.data.rows.map((s) =>
        [s.email, s.lang, s.status]
          .map((v) => '"' + v.replace(/^[=+@-]/, "'$&").replaceAll('"', '""') + '"')
          .join(","),
      ),
    ].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "subscribers-" + (page + 1) + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <div className="p-4 hj-form">
      <details>
        <summary>Import opted-in contacts</summary>
        <div className="hj-form">
          <label>
            Paste up to 50 addresses for double opt-in
            <textarea value={raw} onChange={(e) => setRaw(e.target.value)} />
          </label>
          <select
            aria-label="Language"
            value={lang}
            onChange={(e) => setLang(e.target.value as typeof lang)}
          >
            <option value="hi">Hindi</option>
            <option value="en">English</option>
          </select>
          <label>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />{" "}
            I have permission to contact these addresses.
          </label>
          <Button
            disabled={!marketing || !consent || !raw.trim() || add.isPending}
            onClick={() => add.mutate()}
          >
            Queue confirmation requests
          </Button>
        </div>
      </details>
      <div className="hj-tools">
        <select
          aria-label="Subscriber status"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value as typeof filter);
            setPage(0);
          }}
        >
          {["all", "pending", "active", "unsubscribed", "suppressed"].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <Button variant="outline" disabled={!list.data?.rows.length} onClick={download}>
          Export this page
        </Button>
      </div>
      {list.error ? (
        <p role="alert">Subscribers unavailable.</p>
      ) : list.isPending ? (
        <TableSkeleton />
      ) : (
        list.data.rows.map((s) => (
          <details key={s.id} className="border-b pb-3 break-all">
            <summary>
              {s.email} · {s.lang} · {s.status}
            </summary>
            {list.data.events
              .filter((e) => e.subscriber === s.id)
              .map((e, i) => (
                <p key={i}>
                  {e.kind} · {stamp(e.created_at)}
                </p>
              ))}
          </details>
        ))
      )}
      <Pager page={page} size={50} setPage={setPage} count={list.data?.total ?? 0} />
    </div>
  );
}
