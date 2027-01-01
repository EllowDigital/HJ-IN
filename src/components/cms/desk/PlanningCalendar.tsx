import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { planMonth } from "@/lib/cms/desk.functions";
import { TableSkeleton } from "@/components/loading/Loaders";

const india = "Asia/Kolkata";
const when = new Intl.DateTimeFormat("en-IN", {
  timeZone: india,
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
const monthKey = new Intl.DateTimeFormat("sv-SE", {
  timeZone: india,
  month: "2-digit",
  year: "numeric",
});
export function PlanningCalendar() {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => monthKey.format(new Date()));
  const [page, setPage] = useState(0);
  const { data, error, refetch } = useQuery({
    queryKey: ["desk", "plan", month, page],
    queryFn: () => planMonth({ data: { month, page } }),
    enabled: open,
    staleTime: 30000,
  });
  return (
    <section className="cms-panel p-3">
      <Button variant="ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <CalendarDays />
        Publishing calendar <span aria-hidden>{open ? "−" : "+"}</span>
      </Button>
      {open && (
        <div className="space-y-3 p-1">
          <label className="flex items-center flex-wrap gap-3 text-sm font-medium">
            Month in India
            <input
              type="month"
              value={month}
              className="min-w-0 max-w-full border rounded-md p-2"
              onChange={(e) => {
                if (e.target.value) {
                  setMonth(e.target.value);
                  setPage(0);
                }
              }}
            />
          </label>
          {error ? (
            <Button variant="outline" onClick={() => refetch()}>
              Reload calendar
            </Button>
          ) : !data ? (
            <TableSkeleton />
          ) : !data.total ? (
            <p>No upcoming deadlines, schedules or published articles for this month.</p>
          ) : (
            <>
              <details>
                <summary className="cursor-pointer text-sm font-semibold py-2">
                  Writer activity · {data.team.length}
                </summary>
                <p className="text-sm text-muted-foreground">
                  Grouped by current assignment. Published totals use original publication dates.
                </p>
                {data.team.map((p) => (
                  <div
                    className="flex items-center flex-wrap gap-3 border-b py-2 text-sm"
                    key={p.writer || "none"}
                  >
                    <strong className="break-words min-w-0">{p.name}</strong>
                    <span>{p.published} published</span>
                    <span>{p.scheduled} scheduled</span>
                    <span>
                      {p.deadlines} {p.deadlines === 1 ? "deadline" : "deadlines"}
                    </span>
                    {!!p.overdue && <span className="text-primary">{p.overdue} overdue</span>}
                  </div>
                ))}
              </details>
              {data.rows.map((e) => (
                <Link
                  key={e.article_id + e.kind}
                  to="/admin/desk"
                  search={{ story: e.article_id }}
                  className="grid gap-1 md:grid-cols-[11rem_7rem_minmax(0,1fr)_9rem] items-center border-t py-3 text-sm hover:text-primary"
                >
                  <time dateTime={e.at_time}>{when.format(new Date(e.at_time))} IST</time>
                  <span className="capitalize">{e.kind}</span>
                  <strong className="line-clamp-2 break-words">
                    #{e.number} · {e.title}
                  </strong>
                  <span className="break-words">{e.name}</span>
                </Link>
              ))}
              <div className="flex flex-wrap gap-2 items-center justify-between text-sm">
                <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                {data.total} {data.total === 1 ? "entry" : "entries"} · page {page + 1}
                <Button
                  variant="outline"
                  disabled={(page + 1) * 30 >= data.total}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
