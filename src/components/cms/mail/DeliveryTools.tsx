import { useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { deliveryAction, mailHealth, scheduleMail, type mailbox } from "@/lib/cms/mail.functions";
import { campaignKinds, type Mail, type Delivery } from "@/lib/cms/mail";
type Filters = NonNullable<Parameters<typeof mailbox>[0]["data"]["filters"]>;
const clearFilters: Filters = {
  recipient: "",
  kind: "",
  status: "",
  from: "",
  until: "",
  template: "",
};
export function DeliveryFilters({
  filters,
  update,
}: {
  filters: Filters;
  update: (v: Filters) => void;
}) {
  return (
    <details className="px-4 py-2 border-t text-sm">
      <summary className="cursor-pointer font-medium">
        Filter deliveries {Object.values(filters).filter(Boolean).length > 0 ? "· Active" : ""}
      </summary>
      <form
        className="hj-form grid gap-3 sm:grid-cols-2 xl:grid-cols-3 py-3"
        key={JSON.stringify(filters)}
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const values = Object.fromEntries(data) as Filters;
          if (values.from && values.until && values.until < values.from) {
            toast.error("End date must follow start date.");
            return;
          }
          update(values);
        }}
      >
        <label>
          Recipient
          <input
            name="recipient"
            placeholder="Recipient email"
            maxLength={254}
            defaultValue={filters.recipient}
          />
        </label>
        <label>
          Category
          <select name="kind" defaultValue={filters.kind}>
            <option value="">All types</option>
            {[
              "direct",
              "daily",
              "weekly",
              "breaking",
              "custom",
              "notification",
              "test",
              "confirmation",
              "template",
            ].map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label>
          Delivery status
          <select name="status" defaultValue={filters.status}>
            <option value="">All statuses</option>
            {[
              "pending",
              "sending",
              "sent",
              "delivered",
              "failed",
              "bounced",
              "complained",
              "skipped",
            ].map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label>
          Created from · IST
          <input name="from" type="date" defaultValue={filters.from} />
        </label>
        <label>
          Through · IST
          <input name="until" type="date" defaultValue={filters.until} />
        </label>
        <label>
          Source template ID
          <input
            name="template"
            pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
            placeholder="ID from template details"
            defaultValue={filters.template}
          />
        </label>
        <div className="flex gap-2">
          <Button type="submit">Apply</Button>
          <Button type="reset" variant="outline" onClick={() => update(clearFilters)}>
            Clear
          </Button>
        </div>
      </form>
    </details>
  );
}
const stamp = (value: string) =>
  new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }) + " IST";

function useRefresh() {
  const client = useQueryClient();
  return async () => {
    await Promise.all(
      ["mail", "mail-detail", "mail-health"].map((k) =>
        client.invalidateQueries({ queryKey: [k] }),
      ),
    );
  };
}
export function ServicePanel({
  provider,
  enabled,
}: {
  provider: Awaited<ReturnType<typeof mailbox>>["provider"];
  enabled: boolean;
}) {
  const [expanded, open] = useState(false);
  const refresh = useRefresh();
  const report = useQuery({
    queryKey: ["mail-health"],
    queryFn: () => mailHealth(),
    enabled: expanded,
    staleTime: 60000,
    retry: false,
  });
  const sync = useMutation({
    mutationFn: () => deliveryAction({ data: { action: "sync" } }),
    onSuccess: async (result) => {
      toast.success((result.count ?? 0) + " newsroom receipts synchronized.");
      await refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const data = report.data;
  return (
    <details className="cms-panel text-sm p-4" onToggle={(e) => open(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">
        Delivery health · {provider.domain} · {enabled ? "Configured" : "Paused"}
      </summary>
      <div className="grid md:grid-cols-2 gap-4 mt-4 break-words">
        <div className="space-y-2">
          <p>
            API key {provider.key ? "present" : "unavailable"} ·{" "}
            {provider.sdk ? "Resend SDK" : "Resend HTTP · SDK tools unavailable"}
          </p>
          <p>Domain verification · {data?.status ?? "Unchecked"}</p>
          <p>
            {provider.webhook
              ? "Webhook configured · signature required"
              : provider.sdk
                ? "Provider polling · latest event only"
                : "No automatic event sync"}
          </p>
          <p>Last sent or delivered record · {data?.last ? stamp(data.last) : "—"}</p>
          <details>
            <summary className="cursor-pointer">Sender identities</summary>
            {provider.senders.map((from) => (
              <p key={from} className="text-xs break-all my-1">
                {from}
              </p>
            ))}
          </details>
          {enabled && provider.sdk && (
            <Button variant="outline" disabled={sync.isPending} onClick={() => sync.mutate()}>
              Sync recent receipts
            </Button>
          )}
          {data?.errors.map((failure, i) => (
            <p key={i} className="text-destructive">
              {stamp(failure.updated_at)} · {failure.error || "Delivery failed"}
            </p>
          ))}
        </div>
        <div className="space-y-2">
          <strong>Domain activity · 7 days</strong>
          {report.isFetching ? (
            <p role="status">Checking delivery activity…</p>
          ) : report.error ? (
            <Button variant="outline" onClick={() => report.refetch()}>
              Retry report
            </Button>
          ) : !data?.metrics?.length ? (
            <p>No domain metrics available. Check reporting access and recorded activity.</p>
          ) : (
            data.metrics.map((r) => (
              <div key={r.period} className="grid grid-cols-[5rem_1fr] items-center gap-2">
                <span>
                  {new Date(r.period).toLocaleDateString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    day: "numeric",
                    month: "short",
                  })}
                </span>
                <div>
                  <p>
                    {r.delivered} delivered · {r.sent} sent
                  </p>
                  <progress
                    className="w-full accent-primary"
                    aria-label={"Delivery on " + r.period}
                    value={r.delivered}
                    max={Math.max(1, r.sent, r.delivered)}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </details>
  );
}

export function ScheduleTools({
  message: m,
  sdk,
  close,
}: {
  message: Mail;
  sdk: boolean;
  close: () => void;
}) {
  const [at, setAt] = useState("");
  const refresh = useRefresh();
  const change = useMutation({
    mutationFn: (when: string | null) =>
      scheduleMail({ data: { id: m.id, version: m.updated_at, at: when } }),
    onSuccess: async (_, when) => {
      toast.success(when ? "Schedule changed." : "Scheduled message cancelled.");
      close();
      await refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  if (m.state !== "queued" || !m.send_at || Date.parse(m.send_at) <= Date.now()) return null;
  return (
    <div className="hj-form space-y-2 rounded-md border p-3">
      <strong>Scheduled · {stamp(m.send_at)}</strong>
      {m.provider_schedule && !sdk ? (
        <p>Restore provider access to change this schedule.</p>
      ) : (
        <>
          <label>
            New send time · local time
            <input
              type="datetime-local"
              value={at}
              onChange={(event) => setAt(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={change.isPending || !at || !(Date.parse(at) > Date.now())}
              onClick={() => change.mutate(new Date(at).toISOString())}
            >
              Reschedule
            </Button>
            <Button
              variant="outline"
              disabled={change.isPending}
              onClick={() => {
                if (window.confirm("Cancel this scheduled message for all recipients?"))
                  change.mutate(null);
              }}
            >
              Cancel delivery
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

export function ReceiptTools({
  job,
  message,
  sdk,
}: {
  job: Delivery;
  message: Mail;
  sdk: boolean;
}) {
  const refresh = useRefresh();
  const task = useMutation({
    mutationFn: (action: "refresh" | "share" | "attachment") =>
      deliveryAction({
        data:
          action === "share"
            ? { delivery: job.id, action, confirmed: true }
            : { delivery: job.id, action },
      }),
    onSuccess: async (result, op) => {
      if (op === "refresh") {
        toast.success("Provider status checked.");
        await refresh();
      } else if (op === "attachment" && !result.attachment)
        toast.info("No provider attachment found.");
    },
    onError: (e) => toast.error(e.message),
    gcTime: 0,
  });
  const sent = ["delivered", "sent"].includes(job.status);
  return (
    <>
      <p className="text-xs text-muted-foreground break-all">
        Attempts · {job.attempts}
        {job.provider_id && " · Resend ID " + job.provider_id}
        {job.provider_state && " · " + job.provider_state}
      </p>
      {sdk && job.provider_id && (
        <div className="flex flex-wrap gap-2 my-2">
          <Button
            size="sm"
            variant="outline"
            disabled={task.isPending}
            onClick={() => task.mutate("refresh")}
          >
            Refresh delivery
          </Button>
          {sent && message.attachment && (
            <Button
              size="sm"
              variant="outline"
              disabled={task.isPending}
              onClick={() => task.mutate("attachment")}
            >
              Attachment details
            </Button>
          )}
          {sent &&
            message.kind === "test" &&
            !message.attachment &&
            campaignKinds.includes(message.content.layout ?? "") && (
              <Button
                size="sm"
                variant="outline"
                disabled={task.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      "Create a link valid for one hour? Anyone with it may see this test content and address.",
                    )
                  )
                    task.mutate("share");
                }}
              >
                Share my newsletter test
              </Button>
            )}
          {task.data?.url && (
            <a href={task.data.url} rel="noreferrer" target="_blank" className="underline">
              Open temporary link
            </a>
          )}
          {task.data?.attachment && (
            <p>
              {task.data.attachment.filename} · {task.data.attachment.content_type}{" "}
              {task.data.attachment.size} bytes
            </p>
          )}
        </div>
      )}
    </>
  );
}
