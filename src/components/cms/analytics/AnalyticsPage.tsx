import { DailyChart, RankedBars } from "./AnalyticsCharts";
import { TableSkeleton } from "@/components/loading/Loaders";
import { useState } from "react";
import { useWorkspacePreference } from "@/hooks/useWorkspacePreference";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { analyticsData } from "@/lib/cms/settings.functions";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RefreshCw, ChartNoAxesCombined, Newspaper, FolderTree, Activity } from "lucide-react";
import { CMSPageHeader } from "@/components/cms/workspace/WorkspaceUI";
export function AnalyticsPage() {
  const fetch = useServerFn(analyticsData);
  const [period, setPeriod] = useWorkspacePreference("range", ["7", "30", "90"], "7");
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const firstDay = (length: number) =>
    new Date(Date.parse(today) - (length - 1) * 86400000).toISOString().slice(0, 10);
  const { from, to } = custom ?? { from: firstDay(Number(period)), to: today };
  const days = (Date.parse(to) - Date.parse(from)) / 86400000;
  const validRange = days >= 0 && days <= 90;
  const stats = useQuery({
    enabled: validRange,
    queryKey: ["cms-analytics", from, to],
    queryFn: async () => ({ ...(await fetch({ data: { from, to } })), from, to }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  return (
    <div className="analytics-report">
      <CMSPageHeader
        icon={ChartNoAxesCombined}
        title="Readership analytics"
        description="Track readership and publishing activity. No visitor identities or search terms are recorded."
        actions={
          <Button
            variant="outline"
            className="cms-refresh"
            aria-label="Refresh report"
            title="Refresh report"
            disabled={!validRange || stats.isFetching}
            onClick={() => stats.refetch()}
          >
            <RefreshCw
              className={stats.isFetching ? "animate-spin motion-reduce:animate-none" : ""}
            />{" "}
            <span>Refresh report</span>
          </Button>
        }
      />
      <div className="cms-panel report-controls" aria-busy={stats.isFetching}>
        <div className="report-ranges" role="group" aria-label="Reporting period">
          {(["7", "30", "90"] as const).map((length) => {
            const selected = to === today && from === firstDay(Number(length));
            return (
              <Button
                type="button"
                key={length}
                size="sm"
                aria-pressed={selected}
                variant={selected ? "default" : "outline"}
                onClick={() => {
                  setPeriod(length);
                  setCustom(null);
                }}
              >
                Last {length} days
              </Button>
            );
          })}
        </div>
        <div className="report-dates">
          <div>
            <Label htmlFor="analytics-from">Start date</Label>
            <Input
              id="analytics-from"
              className="mt-2"
              aria-label="Start date"
              type="date"
              value={from}
              onChange={(e) => setCustom({ from: e.target.value, to })}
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
              onChange={(e) => setCustom({ from, to: e.target.value })}
            />
          </div>
        </div>
        <p className="report-note text-xs text-muted-foreground">
          UTC dates · Up to 90 days apart
          {stats.isPlaceholderData && (
            <span role="status"> Updating the report. The previous range remains visible.</span>
          )}
        </p>
      </div>
      {!validRange ? (
        <p role="alert">Select a start and end date in order, up to 90 days apart.</p>
      ) : stats.error ? (
        <p role="alert">
          Analytics unavailable. Check permissions and choose a range of up to 90 days.
        </p>
      ) : stats.isPending ? (
        <TableSkeleton rows={5} />
      ) : (
        <div className="report-body" aria-busy={stats.isFetching}>
          <div className="report-plots">
            <DailyChart
              key={"v" + stats.data.from + stats.data.to}
              from={stats.data.from}
              to={stats.data.to}
              title="Daily article views"
              unit="views"
              events={stats.data.daily.map((d) => ({ date: d.date, value: d.views }))}
            />
            <DailyChart
              key={"p" + stats.data.from + stats.data.to}
              from={stats.data.from}
              to={stats.data.to}
              title="Publication activity"
              unit="articles"
              bars
              events={stats.data.publication.map((d) => ({ date: d.date, value: d.articles }))}
            />
          </div>
          <div className="report-rankings">
            <section className="cms-panel p-5">
              <h2>
                <Activity size={18} aria-hidden />
                Newsroom and reader activity
              </h2>
              <RankedBars
                rows={[
                  ["article_created", "Articles created"],
                  ["article_submitted", "Submitted for review"],
                  ["article_published", "Articles published"],
                  ["contact_submitted", "Contact submissions"],
                  ["reader_search", "Reader searches"],
                ].map(([id, label]) => ({
                  id: id!,
                  label: label!,
                  value: stats.data.activity.find((a) => a.activity === id)?.count ?? 0,
                }))}
              />
            </section>
            <section className="cms-panel p-5">
              <h2>
                <FolderTree size={18} aria-hidden />
                Popular categories · views
              </h2>
              {!stats.data.categories.length && (
                <p className="text-sm text-muted-foreground">
                  No category views recorded in this range.
                </p>
              )}
              <RankedBars
                rows={stats.data.categories.map((row) => ({
                  id: row.id,
                  label: row.name_hi,
                  value: row.views,
                }))}
              />
            </section>
            <section className="cms-panel p-5 report-top">
              <h2>
                <Newspaper size={18} aria-hidden />
                Most-read articles · views
              </h2>
              {!stats.data.top.length && (
                <p className="text-sm text-muted-foreground">
                  No article readership recorded in this range.
                </p>
              )}
              <RankedBars
                rows={stats.data.top.map((row) => ({
                  id: row.id,
                  label: row.title,
                  value: row.views,
                }))}
              />
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
