import { ServicePanel, ScheduleTools, ReceiptTools, DeliveryFilters } from "./DeliveryTools";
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
  mailStories,
  mailOperation,
  subscriberList,
  consentHistory,
  suppressedAddresses,
  importSubscribers,
} from "@/lib/cms/mail.functions";
import {
  addresses,
  campaignKinds,
  confirmationText,
  receiptTypes,
  receiptCopy,
  renderMail,
  type Mail,
} from "@/lib/cms/mail";
import { Composer } from "./Composer";
const clearFilters: NonNullable<Parameters<typeof mailbox>[0]["data"]["filters"]> = {
  recipient: "",
  kind: "",
  status: "",
  from: "",
  until: "",
  template: "",
};
function rate(count: number, denominator: number) {
  return denominator > 0 ? ((count * 100) / denominator).toFixed(1) + "%" : "—";
}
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
  "suppression",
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
  const audience = folder === "subscribers" || folder === "suppression";
  const client = useQueryClient();
  const [filters, filter] = useState(clearFilters);
  const input = {
    page,
    ...(audience ? {} : { filters }),
    q: audience ? "" : q,
    folder: audience ? ("all" as const) : folder,
  };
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
        <Button
          variant="outline"
          onClick={() => {
            void box.refetch();
            if (audience) void client.invalidateQueries({ queryKey: ["subscribers"] });
          }}
        >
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
          <div className="cms-panel grid grid-cols-3 lg:grid-cols-5 xl:grid-cols-11 divide-x">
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
              "cancelled",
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
          {box.data.provider && (
            <ServicePanel provider={box.data.provider} enabled={box.data.ready} />
          )}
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
                    filter(clearFilters);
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
                  placeholder={audience ? "Search email addresses" : "Search subjects"}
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
              {!audience && (
                <DeliveryFilters
                  filters={filters}
                  update={(v) => {
                    filter(v);
                    setPage(0);
                  }}
                />
              )}
              {folder === "subscribers" ? (
                <Subscribers
                  marketing={box.data.marketing}
                  categories={box.data.categories}
                  q={q}
                />
              ) : folder === "suppression" ? (
                <Suppression key={q} q={q} />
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
                  sdk={!!box.data.provider?.sdk && box.data.ready}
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
function Message({
  id: initialId,
  sdk,
  edit,
  close,
}: {
  id: string;
  sdk: boolean;
  edit: (m: Mail) => void;
  close: () => void;
}) {
  const [versions, browse] = useState([initialId]);
  const id = versions.at(-1) ?? initialId;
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
  const back = versions.length > 1 && (
    <Button
      variant="outline"
      onClick={() => {
        browse(versions.slice(0, -1));
        setPage(0);
      }}
    >
      Return to newer version
    </Button>
  );
  if (!item.data)
    return item.error ? (
      <div role="alert">
        Message unavailable. {back}
        <Button variant="outline" onClick={() => item.refetch()}>
          Retry
        </Button>
      </div>
    ) : (
      <TableSkeleton />
    );
  const { message: m, rows, events, total, stats } = item.data;
  return (
    <>
      <h2 className="font-bold text-xl break-words">{m.subject}</h2>
      <small>
        {m.kind} · {stamp(m.updated_at)} · {total} deliveries
      </small>
      <div className="flex flex-wrap items-center gap-2">
        {back}
        {m.content.template && !versions.includes(m.content.template) && (
          <Button
            variant="outline"
            onClick={() => {
              browse([...versions, m.content.template!]);
              setPage(0);
            }}
          >
            {m.kind === "template" ? "Previous template version" : "View source template"}
          </Button>
        )}
      </div>
      {m.kind === "template" && <small className="break-all">Template ID · {m.id}</small>}
      <ScheduleTools message={m} sdk={sdk} close={close} />
      <MessagePreview key={id} message={m} />
      {total > 0 && (
        <section className="rounded-md bg-secondary p-3 text-sm space-y-1">
          <strong>Delivery report</strong>
          <p>Confirmed delivery · {rate(stats.delivered, total)} of all recipients</p>
          <p>
            Observed opens · {rate(stats.opens, total)} · Clicks · {rate(stats.clicks, total)} of
            all recipients
          </p>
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
        {m.state !== "archived" &&
          !(m.send_at && Date.parse(m.send_at) > Date.now() && m.state === "queued") && (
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
          <ReceiptTools job={d} message={m} sdk={sdk} />
          {d.error && <p>{d.error}</p>}
          {d.status === "failed" &&
            !m.provider_schedule &&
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
function MessagePreview({ message: m }: { message: Mail }) {
  const [open, setOpen] = useState(false);
  const numbers = m.content.articles ?? [];
  const lookup = useQuery({
    queryKey: ["mail-stories", "preview", m.lang, numbers],
    queryFn: () => mailStories({ data: { q: "", lang: m.lang, numbers } }),
    enabled: open && numbers.length > 0,
    retry: false,
  });
  const confirm = m.kind === "confirmation";
  const alert = m.kind === "notification";
  function markup() {
    try {
      const key = receiptTypes.find((type) => "system" in m.content && m.content.system === type);
      const copy = key ? receiptCopy(key, m.lang) : null;
      return renderMail({
        lang: m.lang,
        preview: true,
        subject: copy?.subject ?? m.subject,
        recipient: m.content.to?.[0] ?? "{{email}}",
        body: m.content.body,
        signature: m.content.signature,
        stories: lookup.data ?? [],
        text:
          copy?.text ??
          (confirm
            ? confirmationText(m.lang)
            : "text" in m.content && typeof m.content.text === "string"
              ? m.content.text
              : ""),
        confirm,
        action: confirm || alert ? "#preview" : "",
        unsubscribe: campaignKinds.includes(m.kind) ? "#preview" : "",
      });
    } catch {
      return null;
    }
  }
  const html = open ? markup() : null;
  return (
    <details className="rounded border p-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-semibold">Preview message</summary>
      {open && (
        <>
          <p className="py-2 text-sm text-muted-foreground">
            {alert
              ? "Staff alerts use the recipient’s language at send time."
              : "This preview uses current published headlines."}{" "}
            Account and subscription actions are disabled.
          </p>
          {numbers.length > 0 && lookup.isPending ? (
            <p role="status">Loading headlines…</p>
          ) : !html || (numbers.length > 0 && lookup.error) ? (
            <p role="alert">
              Preview unavailable. Check the saved message and article publication status.
            </p>
          ) : (
            <iframe
              title="Saved message preview"
              sandbox=""
              referrerPolicy="no-referrer"
              className="h-80 w-full rounded border"
              srcDoc={html}
            />
          )}
        </>
      )}
    </details>
  );
}
function Suppression({ q }: { q: string }) {
  const [page, setPage] = useState(0);
  const list = useQuery({
    queryKey: ["subscribers", "suppression", q, page],
    queryFn: () => suppressedAddresses({ data: { q, page } }),
  });
  return (
    <section className="p-4 space-y-3 text-sm">
      <h2 className="font-semibold">Suppressed addresses</h2>
      <p>
        Provider reports prevent further sends to these addresses, including those without a
        newsletter subscription.
      </p>
      {list.isPending ? (
        <TableSkeleton />
      ) : list.error ? (
        <p role="alert">Suppression list unavailable. Use Refresh to retry.</p>
      ) : !list.data.rows.length ? (
        <p>No matching addresses.</p>
      ) : (
        list.data.rows.map((row) => (
          <div key={row.email} className="border-t pt-2 break-words">
            <strong>{row.email}</strong>
            <p>
              {row.reason} · {stamp(row.created_at)}
            </p>
          </div>
        ))
      )}
      <Pager page={page} size={50} setPage={setPage} count={list.data?.total ?? 0} />
    </section>
  );
}
function SubscriberHistory({ subscriber }: { subscriber: string }) {
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const history = useQuery({
    queryKey: ["subscribers", "consent", subscriber, page],
    queryFn: () => consentHistory({ data: { subscriber, page } }),
    enabled: open,
  });
  return (
    <details className="mt-2 text-sm" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer">Consent history</summary>
      {open &&
        (history.isPending ? (
          <p role="status">Loading…</p>
        ) : history.error ? (
          <Button variant="outline" onClick={() => history.refetch()}>
            Retry consent history
          </Button>
        ) : (
          <>
            {!history.data.total && <p>No consent events recorded.</p>}
            {history.data.rows.map((row) => (
              <p key={row.id}>
                {row.kind} · {row.source} · {stamp(row.created_at)}
              </p>
            ))}
            {history.data.total > 20 && (
              <Pager page={page} size={20} setPage={setPage} count={history.data.total} />
            )}
          </>
        ))}
    </details>
  );
}
function Subscribers({
  q,
  marketing,
  categories,
}: {
  q: string;
  marketing: boolean;
  categories: Awaited<ReturnType<typeof mailbox>>["categories"];
}) {
  const [paging, move] = useState({ page: 0, q });
  const page = paging.q === q ? paging.page : 0;
  const setPage = (next: number) => move({ q, page: next });
  const [filter, setFilter] = useWorkspacePreference(
    "subscriberStatus",
    ["all", "active", "pending", "suppressed", "unsubscribed"],
    "all",
  );
  const [edition, setEdition] = useWorkspacePreference(
    "subscriberLanguage",
    ["all", "hi", "en"],
    "all",
  );
  const [category, setCategory] = useState("");
  const [raw, setRaw] = useState(""),
    [lang, setLang] = useState<"hi" | "en">("hi"),
    [consent, setConsent] = useState(false);
  const list = useQuery({
    queryKey: ["subscribers", "list", page, filter, q, edition, category],
    queryFn: () =>
      subscriberList({
        data: { page, filter, q, lang: edition, ...(category ? { category } : {}) },
      }),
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
      "email,language,status,category_ids",
      ...list.data.rows.map((s) =>
        [s.email, s.lang, s.status, s.categories.join("|")]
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
        <select
          aria-label="Subscriber language"
          value={edition}
          onChange={(e) => {
            setEdition(e.target.value as typeof edition);
            setPage(0);
          }}
        >
          <option value="all">Both editions</option>
          <option value="hi">Hindi</option>
          <option value="en">English</option>
        </select>
        <select
          aria-label="Explicit category preference"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(0);
          }}
        >
          <option value="">All category preferences</option>
          {categories.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name_en || item.name_hi}
            </option>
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
      ) : !list.data.rows.length ? (
        <p>No matching subscribers.</p>
      ) : (
        list.data.rows.map((s) => (
          <details key={s.id} className="border-b pb-3 break-all">
            <summary>
              {s.email} · {s.lang} · {s.status}
            </summary>
            <p className="text-sm">
              {s.categories.length
                ? s.categories
                    .map((id) => {
                      const item = categories.find((c) => c.id === id);
                      return item?.name_en || item?.name_hi || "Inactive category";
                    })
                    .join(", ")
                : "All categories"}
            </p>
            <SubscriberHistory subscriber={s.id} />
          </details>
        ))
      )}
      <Pager page={page} size={50} setPage={setPage} count={list.data?.total ?? 0} />
    </div>
  );
}
