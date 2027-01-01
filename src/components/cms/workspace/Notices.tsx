import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "sonner";
import { notices, readNotice, announce } from "@/lib/cms/desk.functions";
export default function Notices({ unread, admin }: { unread: number; admin: boolean }) {
  const [open, setOpen] = useState(false),
    [page, setPage] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const cache = useQueryClient();
  const [body, setBody] = useState(""),
    [key, setKey] = useState(() => crypto.randomUUID());
  const post = useMutation({
    mutationFn: () => announce({ data: { id: key, body } }),
    onSuccess: async (n) => {
      setKey(crypto.randomUUID());
      setBody("");
      setOpen(false);
      setPage(0);
      toast.success(
        n ? "Announcement posted to " + n + " staff." : "Announcement was already posted.",
      );
      await Promise.all(
        ["staff-access", "notices", "desk"].map((k) => cache.invalidateQueries({ queryKey: [k] })),
      );
    },
    onError: () => toast.error("Cannot post this announcement. Please retry."),
  });
  const query = useQuery({
    queryKey: ["notices", page, unreadOnly],
    queryFn: () => notices({ data: { page, unread: unreadOnly } }),
    enabled: open,
  });
  const mark = useMutation({
    mutationFn: (id: string | null) => readNotice({ data: { id } }),
    onError: () => toast.error("Could not mark notifications as read. Please retry."),
    onSuccess: async (_, id) => {
      if (!id || (unreadOnly && query.data?.rows.length === 1)) setPage(0);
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
        <DialogTitle>Notifications ({unread} unread)</DialogTitle>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => {
              setUnreadOnly(e.target.checked);
              setPage(0);
            }}
          />
          Show unread only
        </label>
        {admin && (
          <details>
            <summary className="cursor-pointer py-2 font-semibold">New announcement</summary>
            <label className="grid gap-1 text-sm">
              Message to all active staff
              <textarea
                className="min-h-24 border p-2 rounded"
                maxLength={1000}
                disabled={post.isPending}
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  setKey(crypto.randomUUID());
                }}
              />
            </label>
            <Button
              className="mt-2"
              disabled={!body.trim() || post.isPending}
              onClick={() => {
                if (
                  window.confirm("Notify all active staff, including email for staff who opted in?")
                )
                  post.mutate();
              }}
            >
              Post announcement
            </Button>
          </details>
        )}
        <Button
          variant="outline"
          disabled={!unread || mark.isPending}
          onClick={() => mark.mutate(null)}
        >
          Mark all as read
        </Button>
        {query.isPending ? (
          "Loading notifications…"
        ) : query.error ? (
          <div role="alert">
            Could not load your inbox.{" "}
            <Button variant="outline" onClick={() => query.refetch()}>
              Retry
            </Button>
          </div>
        ) : !query.data?.rows.length ? (
          unreadOnly ? (
            "You have no unread notifications on this page."
          ) : (
            "Your inbox is empty."
          )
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
