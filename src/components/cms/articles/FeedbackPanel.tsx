import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { editorFeedback } from "@/lib/cms/desk.functions";
import { Button } from "@/components/ui/button";

export function FeedbackPanel({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const history = useQuery({
    queryKey: ["editor-feedback", id, page],
    enabled: open,
    queryFn: () => editorFeedback({ data: { id, page } }),
  });
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Editorial feedback</summary>
      <div className="space-y-3 py-3 text-sm">
        {history.error ? (
          <Button variant="outline" onClick={() => history.refetch()}>
            Reload feedback
          </Button>
        ) : history.isPending ? (
          <p role="status">Loading feedback…</p>
        ) : !history.data.rows.length ? (
          <p>No decisions or comments yet.</p>
        ) : (
          history.data.rows.map((row) => (
            <div className="border-b pb-2" key={row.id}>
              <strong className="capitalize">
                {row.kind.replaceAll("_", " ")} · v{row.revision}
              </strong>
              <small className="block">{new Date(row.created_at).toLocaleString()}</small>
              {row.note && <p className="whitespace-pre-wrap break-words">{row.note}</p>}
            </div>
          ))
        )}
        {(page > 0 || history.data?.more) && (
          <div className="flex justify-between">
            <Button variant="ghost" disabled={!page} onClick={() => setPage(page - 1)}>
              Newer
            </Button>
            <Button
              variant="ghost"
              disabled={!history.data?.more}
              onClick={() => setPage(page + 1)}
            >
              Older
            </Button>
          </div>
        )}
        <Link to="/admin/desk" search={{ story: id }} className="underline">
          Respond in Review desk
        </Link>
      </div>
    </details>
  );
}
