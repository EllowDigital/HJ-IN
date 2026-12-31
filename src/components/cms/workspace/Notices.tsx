import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { notices, readNotice } from "@/lib/cms/desk.functions";
export default function Notices({ unread }: { unread: number }) {
  const [open, setOpen] = useState(false),
    [page, setPage] = useState(0);
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ["notices", page],
    queryFn: () => notices({ data: { page } }),
    enabled: open,
  });
  const mark = useMutation({
    mutationFn: (id: string | null) => readNotice({ data: { id } }),
    onSuccess: async () => {
      await Promise.all(
        ["staff-access", "notices"].map((k) => cache.invalidateQueries({ queryKey: [k] })),
      );
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" aria-label={"Notifications, " + unread + " unread"}>
          <Bell />
          {unread > 0 && <strong className="text-primary">{unread}</strong>}
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="max-h-[82dvh] overflow-y-auto">
        <DialogTitle>Notifications</DialogTitle>
        <Button
          variant="outline"
          disabled={!unread || mark.isPending}
          onClick={() => mark.mutate(null)}
        >
          Mark all as read
        </Button>
        {query.isPending ? (
          "Loading notifications…"
        ) : query.error || mark.error ? (
          <p role="alert">Could not update your inbox.</p>
        ) : !query.data?.rows.length ? (
          "Your inbox is empty."
        ) : (
          query.data.rows.map((n) => (
            <div key={n.id} className="border-b pb-2">
              <p className={n.read_at ? "" : "font-bold"}>
                {n.article_id ? (
                  <Link
                    to="/admin/desk"
                    search={{ story: n.article_id }}
                    className="underline"
                    onClick={() => {
                      if (!n.read_at) mark.mutate(n.id);
                      setOpen(false);
                    }}
                  >
                    {n.body}
                  </Link>
                ) : (
                  n.body
                )}
              </p>
              <small>{new Date(n.created_at).toLocaleString()}</small>
              {!n.read_at && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={mark.isPending}
                  onClick={() => mark.mutate(n.id)}
                >
                  Mark read
                </Button>
              )}
            </div>
          ))
        )}
        <div className="flex justify-between">
          <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <Button variant="outline" disabled={!query.data?.more} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
