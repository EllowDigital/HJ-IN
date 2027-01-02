import { useWorkspacePreference } from "@/hooks/useWorkspacePreference";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  LayoutDashboard,
  History,
  Radio,
  Users,
  FolderTree,
  Image,
  ChevronRight,
  PenSquare,
  FileText,
  RefreshCw,
  Eye,
  Clock3,
  ClipboardCheck,
  CheckCircle2,
} from "lucide-react";
import { dashboardData } from "@/lib/cms/records.functions";
import { articleStatusLabels } from "@/lib/cms/listing";
import { Button } from "@/components/ui/button";
import { DashboardSkeleton } from "@/components/loading/Loaders";
import {
  ArticleStatusBadge,
  CMSPageHeader,
  CMSViewSwitch,
  CMSPanel,
  CMSEmptyState,
} from "./WorkspaceUI";

export default function NewsroomDashboard() {
  const [view, setView] = useWorkspacePreference("stories", ["updated", "published"], "updated");
  const fetch = useServerFn(dashboardData);
  const dashboard = useQuery({ queryKey: ["cms-dashboard"], queryFn: () => fetch(), retry: false });
  const data = dashboard.data;
  const recent = view === "updated";
  const items = recent ? data?.recent : data?.published;
  return (
    <div className="space-y-6">
      <CMSPageHeader
        icon={LayoutDashboard}
        title="Newsroom overview"
        description={new Intl.DateTimeFormat("en-IN", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        }).format(new Date())}
        actions={
          <Button
            variant="outline"
            className="cms-refresh"
            title="Refresh overview"
            aria-label="Refresh"
            disabled={dashboard.isFetching}
            onClick={() => dashboard.refetch()}
          >
            <RefreshCw
              className={dashboard.isFetching ? "animate-spin motion-reduce:animate-none" : ""}
            />
            <span>Refresh</span>
          </Button>
        }
      />
      {dashboard.error && (
        <div
          role="alert"
          className="rounded-sm border border-destructive/30 bg-background p-4 text-sm text-destructive"
        >
          The overview could not be refreshed.{" "}
          {data ? "Your last loaded overview is still shown below." : "Use Refresh to try again."}
        </div>
      )}
      {dashboard.isPending ? (
        <DashboardSkeleton />
      ) : (
        data && (
          <>
            {data.counts.length > 0 && (
              <section
                aria-label="Article workflow"
                aria-busy={dashboard.isFetching}
                className="dashboard-counts"
              >
                {data.counts.map((item) => {
                  const Icon = {
                    draft: FileText,
                    in_review: ClipboardCheck,
                    scheduled: Clock3,
                    published: CheckCircle2,
                  }[item.status];
                  return (
                    <Link
                      key={item.status}
                      to="/admin/articles"
                      search={{ status: item.status }}
                      className="cms-panel count-card"
                      data-state={item.status}
                    >
                      <span className="count-symbol">
                        <Icon size={19} aria-hidden />
                      </span>
                      <div className="count-info">
                        <span>{articleStatusLabels[item.status]}</span>
                        <strong>{item.count.toLocaleString("en-IN")}</strong>
                      </div>
                      <ArrowUpRight size={16} className="text-muted-foreground" aria-hidden />
                    </Link>
                  );
                })}
              </section>
            )}
            <section
              className="cms-panel grid gap-5 p-4 sm:grid-cols-3"
              aria-label="Editorial totals"
            >
              <div className="space-y-3 text-sm">
                <Link to="/admin/articles" className="flex justify-between gap-2 hover:underline">
                  Total articles <strong>{data.all?.toLocaleString("en-IN")}</strong>
                </Link>
                <Link
                  to="/admin/articles"
                  search={{ from: data.today, to: data.today, status: "published" }}
                  className="flex justify-between gap-2 text-primary hover:underline"
                >
                  Published today · IST <strong>{data.todayCount?.toLocaleString("en-IN")}</strong>
                </Link>
              </div>
              {(["categories", "tags"] as const).map((group) => {
                const top = group === "categories" ? data.topCategories : data.topTags;
                return (
                  <div key={group} className="min-w-0 text-sm">
                    <h3 className="mb-2 font-semibold">Most-used {group}</h3>
                    {!top?.length && (
                      <p className="text-muted-foreground">No linked articles yet.</p>
                    )}
                    {top?.map((term) => (
                      <Link
                        to="/admin/articles"
                        search={group === "categories" ? { category: term.id } : { tag: term.id }}
                        key={term.id}
                        className="flex justify-between gap-2 py-1 hover:underline"
                      >
                        <span className="truncate" lang="hi">
                          {term.name_hi}
                        </span>
                        <strong>{term.usage}</strong>
                      </Link>
                    ))}
                  </div>
                );
              })}
            </section>
            <div className="dashboard-lists">
              <section className="cms-panel dashboard-stories">
                <div className="cms-heading-row cms-panel-title">
                  <h2 className="sr-only">Article activity</h2>
                  <CMSViewSwitch
                    label="Story list"
                    value={view}
                    onChange={setView}
                    options={[
                      {
                        value: "updated",
                        label:
                          data.role === "journalist" ? "My recent stories" : "Recently updated",
                        icon: History,
                      },
                      { value: "published", label: "Recently published", icon: Radio },
                    ]}
                  />
                  <Link
                    to="/admin/articles"
                    className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
                  >
                    All articles <ArrowUpRight size={16} aria-hidden />
                  </Link>
                </div>
                {items?.length ? (
                  <ul
                    className="desk-story-list"
                    aria-label={recent ? "Recently updated stories" : "Recently published stories"}
                  >
                    {items.map((a) => {
                      const date = "updated_at" in a ? a.updated_at : a.published_at;
                      return (
                        <li key={a.id}>
                          <Link
                            to="/admin/articles/$id/edit"
                            params={{ id: a.id }}
                            className="desk-story"
                          >
                            <span className="story-id">#{a.article_number}</span>
                            <span lang="hi" className="desk-story-title">
                              {a.title}
                            </span>
                            <ArticleStatusBadge status={"status" in a ? a.status : "published"} />
                            {date && (
                              <time dateTime={date} title={new Date(date).toLocaleString("en-IN")}>
                                {new Date(date).toLocaleDateString("en-IN", {
                                  day: "numeric",
                                  month: "short",
                                })}
                              </time>
                            )}
                            <ChevronRight size={16} aria-hidden />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <CMSEmptyState
                    title={recent ? "Your next story starts here" : "No published stories yet"}
                    description={
                      recent
                        ? "Your latest drafts and edits will appear here."
                        : "Stories will appear here when published."
                    }
                    icon={FileText}
                    action={
                      recent && (
                        <Button asChild>
                          <Link to="/admin/articles/new">
                            <PenSquare />
                            New article
                          </Link>
                        </Button>
                      )
                    }
                  />
                )}
              </section>
              <div className="dashboard-side">
                <CMSPanel title="Publication totals">
                  <dl className="desk-totals">
                    <div>
                      <dt>
                        <Eye size={17} aria-hidden />
                        Article views
                      </dt>
                      <dd>{data.views.toLocaleString("en-IN")}</dd>
                    </div>
                    {data.totals.map((item) => {
                      const Icon =
                        item.table === "media_assets"
                          ? Image
                          : item.table === "authors"
                            ? Users
                            : FolderTree;
                      return (
                        <div key={item.table}>
                          <dt>
                            <Icon size={17} aria-hidden />
                            {item.table === "media_assets"
                              ? "Media assets"
                              : item.table === "authors"
                                ? "Authors"
                                : "Categories"}
                          </dt>
                          <dd>{item.count.toLocaleString("en-IN")}</dd>
                        </div>
                      );
                    })}
                  </dl>
                </CMSPanel>
                {data.activity.length > 0 && (
                  <CMSPanel title="Staff activity">
                    <div className="activity-feed">
                      {data.activity.map((a) => (
                        <div key={a.id} className="activity-event">
                          <p className="text-sm font-medium capitalize">
                            {a.profiles?.full_name || "System"} · {a.action.replaceAll("_", " ")} ·{" "}
                            {a.entity_type.replaceAll("_", " ")}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {a.changed_fields?.length
                              ? a.changed_fields
                                  .map((name) => name.replaceAll("_", " "))
                                  .join(", ") + " · "
                              : ""}
                            {new Date(a.created_at).toLocaleString("en-IN")}
                          </p>
                        </div>
                      ))}
                    </div>
                  </CMSPanel>
                )}
              </div>
            </div>
          </>
        )
      )}
    </div>
  );
}
