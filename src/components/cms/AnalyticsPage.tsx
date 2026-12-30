import { TableSkeleton } from "@/components/loading/Loaders";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { analyticsData } from "@/lib/cms/settings.functions";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RefreshCw } from "lucide-react";
import { CMSPageHeader } from "./WorkspaceUI";
export function AnalyticsPage() {
  const fetch = useServerFn(analyticsData);
  const [from, setFrom] = useState(new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)),
    [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const days=(Date.parse(to)-Date.parse(from))/86400000;
  const validRange=days>=0&&days<=90;
  const stats = useQuery({
    enabled:validRange,
    queryKey: ["cms-analytics", from, to],
    queryFn: () => fetch({ data: { from, to } }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const peak=Math.max(1,...(stats.data?.daily.map(d=>d.views)??[]));
  return (
    <div className="analytics-report mx-auto w-full min-w-0 md:py-2">
      <CMSPageHeader
        title="Readership analytics"
        description="Aggregate newsroom and reader activity. No individual visitor records or search terms are stored."
        actions={
          <Button variant="outline" disabled={!validRange||stats.isFetching} onClick={() => stats.refetch()}>
            <RefreshCw
              className={stats.isFetching ? "animate-spin motion-reduce:animate-none" : ""}
            />{" "}
            Refresh report
          </Button>
        }
      />
      <div
        className="cms-panel mb-6 grid gap-4 p-5 sm:grid-cols-2"
        aria-busy={stats.isFetching}
      >
        <div>
          <Label htmlFor="analytics-from">Start date</Label>
          <Input
            id="analytics-from"
            className="mt-2"
            aria-label="Start date"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="analytics-to">End date</Label>
          <Input
            id="analytics-to"
            className="mt-2"
            aria-label="End date"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          Choose a range of up to 90 days. Counts reflect recorded activity in this range.
        </p>
      </div>
      {!validRange?<p role="alert">Select a start and end date in order, up to 90 days apart.</p>:stats.error ? (
        <p role="alert">
          Analytics unavailable. Check permissions and choose a range of up to 90 days.
        </p>
      ) : stats.isPending ? (
        <TableSkeleton rows={5} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2 items-start" aria-busy={stats.isFetching}>
          <section className="cms-panel p-5">
            <h2 className="mb-4 text-xl">Newsroom and reader activity</h2>
            {(
              [
                ["article_created", "Articles created"],
                ["article_submitted", "Submitted for review"],
                ["article_published", "Articles published"],
                ["contact_submitted", "Contact submissions"],
                ["reader_search", "Reader searches"],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="flex justify-between gap-4 py-2">
                <span>{label}</span>
                <strong>{stats.data?.activity.find((a) => a.activity === key)?.count ?? 0}</strong>
              </div>
            ))}
          </section>
          <section className="cms-panel p-5">
            <h2 className="text-xl mb-4">Daily article views</h2>
            {stats.data?.daily.length ? (
              <div className="max-h-72 overflow-y-auto pr-2" role="region" aria-label="Daily article views" tabIndex={0}>{stats.data.daily.map((d) => (
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3 items-center py-2 text-sm tabular-nums" key={d.date}>
                  <span>{d.date}</span>
                  <span className="h-2 rounded-full bg-secondary" aria-hidden><span className="block h-full rounded-full bg-primary" style={{width:(100*d.views/peak)+"%"}}/></span><strong>{d.views}</strong>
                </div>
              ))}</div>
            ) : (
              <p className="text-muted-foreground">No recorded views in this range.</p>
            )}
          </section>
          <section className="cms-panel p-5">
            <h2 className="text-xl mb-4">Most-read articles</h2>
            {!stats.data?.top.length && (
              <p className="text-sm text-muted-foreground">
                No article readership recorded in this range.
              </p>
            )}
            {stats.data?.top.map((a) => (
              <div
                key={a.id}
                className="border-b border-border grid grid-cols-[minmax(0,1fr)_auto] py-3 gap-5"
              >
                <span className="min-w-0 break-words">{a.title}</span>
                <strong className="tabular-nums">{a.views}</strong>
              </div>
            ))}
          </section>
          <section className="cms-panel p-5">
            <h2 className="mb-4 text-xl">Popular categories</h2>
            {!stats.data?.categories.length && (
              <p className="text-sm text-muted-foreground">
                Category readership will appear here as stories are read.
              </p>
            )}
            {stats.data?.categories.map((c) => (
              <div key={c.id} className="flex justify-between gap-4 border-b border-border py-3">
                <span>{c.name_hi}</span>
                <strong>{c.views}</strong>
              </div>
            ))}
          </section>
          <section className="cms-panel p-5">
            <h2 className="mb-4 text-xl">Publication activity</h2>
            {!stats.data?.publication.length && (
              <p className="text-sm text-muted-foreground">
                No publication activity recorded in this range.
              </p>
            )}
            {stats.data?.publication.map((p) => (
              <div key={p.date} className="flex justify-between gap-4 border-b border-border py-3">
                <span>{p.date}</span>
                <strong>{p.articles} articles</strong>
              </div>
            ))}
          </section>
        </div>
      )}
    </div>
  );
}
