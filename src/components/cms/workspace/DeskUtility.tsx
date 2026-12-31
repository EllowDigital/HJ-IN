import { useState } from "react";
import { Search } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { deskList, diagnostics } from "@/lib/cms/desk.functions";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
export default function DeskUtility({
  items,
  admin,
  theme,
  toggle,
}: {
  items: { to: string; label: string }[];
  admin: boolean;
  theme: string;
  toggle: () => void;
}) {
  const [open, setOpen] = useState(false),
    [input, setInput] = useState(""),
    [audit, setAudit] = useState(false),
    [page, setPage] = useState(0);
  const q = useDebouncedValue(input.trim(), 300);
  const stories = useQuery({
    queryKey: ["desk", "find", q],
    queryFn: () => deskList({ data: { page: 0, q, size: 10, order: "updated_at" } }),
    enabled: open && !!q && !audit,
  });
  const history = useQuery({
    queryKey: ["desk", "audit", page],
    queryFn: () => diagnostics({ data: { page } }),
    enabled: admin && open && audit,
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) {
          setAudit(false);
          setInput("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Search newsroom and preferences">
          <Search />
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="max-h-[85dvh] overflow-y-auto">
        <DialogTitle>{audit ? "Staff and system activity" : "Search newsroom"}</DialogTitle>
        {audit ? (
          <>
            <Button variant="outline" onClick={() => setAudit(false)}>
              Back to search
            </Button>
            {history.isPending ? (
              "Loading activity…"
            ) : history.error ? (
              <p role="alert">Activity unavailable.</p>
            ) : (
              <>
                {history.data.system && (
                  <div className="p-3 bg-secondary text-sm rounded">
                    <strong>Developer checks</strong>
                    <p>
                      Database connected · Cloudinary keys{" "}
                      {history.data.system.cloudinary ? "present" : "missing"} · Mail{" "}
                      {history.data.system.mail ? "configured" : "off"} · Newsletters{" "}
                      {history.data.system.newsletters ? "configured" : "off"} · Setup switch{" "}
                      {history.data.system.setup ? "on" : "off"}
                    </p>
                  </div>
                )}
                {history.data.rows.map((h) => (
                  <div className="border-b pb-2 break-words" key={h.id}>
                    <strong className="capitalize">{h.kind.replaceAll("_", " ")}</strong>
                    <p className="text-sm">
                      {h.actor} · {new Date(h.date).toLocaleString()}
                    </p>
                    <small>{h.details}</small>
                  </div>
                ))}
                <div className="flex justify-between">
                  <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!history.data.more}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </Button>
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <input
              aria-label="Search sections or stories"
              maxLength={90}
              placeholder="Page, headline or article number"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="w-full border p-3 rounded"
            />
            {q && (
              <div>
                {stories.isPending
                  ? "Finding articles…"
                  : stories.error
                    ? "Stories unavailable"
                    : !stories.data.rows.length
                      ? "No matching stories"
                      : stories.data.rows.map((t) => (
                          <Link
                            className="block py-2 hover:text-primary"
                            key={t.article_id}
                            to="/admin/desk"
                            search={{ story: t.article_id }}
                            onClick={() => setOpen(false)}
                          >
                            #{t.articles.article_number} · {t.articles.title}
                          </Link>
                        ))}
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-2">
              {items
                .filter((i) => i.label.toLowerCase().includes(input.trim().toLowerCase()))
                .map((i) => (
                  <Link
                    key={i.to}
                    to={i.to}
                    onClick={() => setOpen(false)}
                    className="border rounded p-2 hover:text-primary"
                  >
                    {i.label}
                  </Link>
                ))}
            </div>
            <Button variant="outline" onClick={toggle}>
              Use {theme === "light" ? "navy" : "light"} sidebar
            </Button>
            {admin && (
              <Button variant="outline" onClick={() => setAudit(true)}>
                Staff and system activity
              </Button>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
