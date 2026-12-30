import type { getStaffAccess } from "@/lib/cms/access.functions";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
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
import { Badge } from "@/components/ui/badge";
import { DashboardSkeleton } from "@/components/loading/Loaders";
import { ArticleStatusBadge, CMSPanel, CMSEmptyState } from "./WorkspaceUI";

export default function NewsroomDashboard() {
  const fetch = useServerFn(dashboardData);
  const access = useQueryClient().getQueryData<Awaited<ReturnType<typeof getStaffAccess>>>([
    "staff-access",
  ]);
  const dashboard = useQuery({ queryKey: ["cms-dashboard"], queryFn: () => fetch(), retry: false });
  const data = dashboard.data;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div>
          {access && (
            <Link
              to="/admin/profile"
              className="mb-2 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"
            >
              {access.profile.photo && (
                <img
                  alt=""
                  width={32}
                  height={32}
                  className="size-8 rounded-full object-cover"
                  src={access.profile.photo}
                />
              )}
              <span className="break-words">
                {access.profile.full_name} ·{" "}
                {access.profile.designation || access.role.replaceAll("_", " ")}
              </span>
            </Link>
          )}
          <h1 className="text-3xl font-semibold">Newsroom overview</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {new Intl.DateTimeFormat("en-IN", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
              timeZone: "Asia/Kolkata",
            }).format(new Date())}
          </p>
        </div>
        <Button
          variant="outline"
          disabled={dashboard.isFetching}
          onClick={() => dashboard.refetch()}
        >
          <RefreshCw
            className={dashboard.isFetching ? "animate-spin motion-reduce:animate-none" : ""}
          />
          Refresh
        </Button>
      </div>
      {dashboard.error && (
        <div
          role="alert"
          className="rounded-sm border border-destructive/30 bg-background p-4 text-sm text-destructive"
        >
          The overview could not be refreshed.{" "}
          {data
            ? "Your last loaded overview is still shown below."
            : "Use Refresh overview to try again."}
        </div>
      )}
      {dashboard.isPending ? (
        <DashboardSkeleton />
      ) : (
        data && (
          <>
            <section
              aria-label="Article workflow"
              aria-busy={dashboard.isFetching}
              className="grid grid-cols-2 gap-3 xl:grid-cols-4"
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
                    <div className="flex items-center justify-between gap-2">
                      <span className="count-symbol">
                        <Icon size={19} />
                      </span>
                      <ArrowUpRight size={16} className="text-muted-foreground" />
                    </div>
                    <div className="mt-4 text-3xl font-semibold tabular-nums leading-none">
                      {item.count.toLocaleString("en-IN")}
                    </div>
                    <span className="mt-2 block text-sm font-medium text-muted-foreground">
                      {articleStatusLabels[item.status]}
                    </span>
                  </Link>
                );
              })}
            </section>
            <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.8fr)_minmax(275px,1fr)]">
              <CMSPanel
                title={data.role === "journalist" ? "My recent stories" : "Recently updated"}
                actions={
                  <Link
                    to="/admin/articles"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    All articles <ArrowUpRight className="size-3.5" />
                  </Link>
                }
              >
                {data.recent.length ? (
                  <ul className="-my-2 divide-y divide-border">
                    {data.recent.map((a) => (
                      <li key={a.id}>
                        <Link
                          to="/admin/articles/$id/edit"
                          params={{ id: a.id }}
                          className="-mx-2 grid gap-2 rounded-sm px-2 py-4 transition-colors hover:bg-secondary sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                        >
                          <div className="min-w-0">
                            <p lang="hi" className="line-clamp-2 text-base font-semibold">
                              {a.title}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              Updated{" "}
                              {new Date(a.updated_at).toLocaleDateString("en-IN", {
                                day: "numeric",
                                month: "short",
                              })}
                            </p>
                          </div>
                          <span className="flex items-center gap-2">
                            <Badge variant="outline" className="text-[10px]">
                              #{a.article_number}
                            </Badge>
                            <ArticleStatusBadge status={a.status} />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <CMSEmptyState
                    title="Your next story starts here"
                    description="Saved drafts and published articles will appear here. "
                    icon={FileText}
                    action={
                      <Button asChild>
                        <Link to="/admin/articles/new">
                          <PenSquare /> Write the first story
                        </Link>
                      </Button>
                    }
                  />
                )}
              </CMSPanel>
              <div className="space-y-6">
                <CMSPanel title="Publication totals">
                  <div className="space-y-3">
                    <p className="flex justify-between items-center gap-2">
                      <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                        <Eye size={16} />
                        Article views
                      </span>
                      <b className="tabular-nums">{data.views.toLocaleString("en-IN")}</b>
                    </p>
                    {data.totals.map((item) => (
                      <p
                        className="border-t pt-3 flex justify-between gap-2 items-center"
                        key={item.table}
                      >
                        <span className="text-sm text-muted-foreground capitalize">
                          {item.table === "media_assets"
                            ? "Media assets"
                            : item.table.replaceAll("_", " ")}
                        </span>
                        <b className="tabular-nums">{item.count.toLocaleString("en-IN")}</b>
                      </p>
                    ))}
                  </div>
                </CMSPanel>
                <CMSPanel title="Recently published">
                  {data.published.length ? (
                    <div className="divide-y divide-border">
                      {data.published.map((a) => (
                        <Link
                          key={a.id}
                          to="/admin/articles/$id/edit"
                          params={{ id: a.id }}
                          className="block py-3 first:pt-0 last:pb-0 hover:text-primary"
                        >
                          <p lang="hi" className="line-clamp-2 text-base font-medium">
                            {a.title}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            #{a.article_number} · Published
                          </p>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <p className="py-4 text-sm text-muted-foreground">
                      Published stories will appear here when your team is ready.
                    </p>
                  )}
                </CMSPanel>
                {data.activity.length > 0 && (
                  <CMSPanel title="Staff activity">
                    <div className="divide-y divide-border">
                      {data.activity.map((a) => (
                        <div key={a.id} className="py-3 first:pt-0 last:pb-0">
                          <p className="text-xs font-medium capitalize">
                            {a.profiles?.full_name || "System"} · {a.action.replaceAll("_", " ")} ·{" "}
                            {a.entity_type.replaceAll("_", " ")}
                          </p>
                          <p className="mt-1 text-[11px] text-muted-foreground">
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
