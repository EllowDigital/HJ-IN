import { useEdition } from "@/hooks/useEdition";
import { canonicalSlug } from "@/lib/share";
import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useQuery } from "@tanstack/react-query";
import { publishedListOptions } from "@/data/publication";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useServerFn } from "@tanstack/react-start";
import { recordSearch } from "@/lib/public-submissions.functions";
import { Button } from "@/components/ui/button";

export function SearchDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const english = useEdition() === "en";
  const lang = english ? ("en" as const) : undefined;
  const [q, setQ] = useState("");
  const navigate = useNavigate();
  const record = useServerFn(recordSearch);
  const query = useDebouncedValue(q.trim(), 300);
  const publication = useQuery({
    ...publishedListOptions({ lang, q: query, page: 1 }),
    enabled: open && Boolean(query),
  });
  const waiting = query !== q.trim() || publication.isPending;
  const results = waiting ? [] : (publication.data?.articles ?? []).slice(0, 5);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    void record().catch(() => {});

    onOpenChange(false);
    navigate({ to: "/search", search: { lang, q: q.trim() } });
  };

  const go = (slug: string) => {
    onOpenChange(false);
    navigate({ to: "/news/$slug", params: { slug } });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={english ? "Close" : "बंद करें"}
        aria-describedby={undefined}
        className="top-[10%] w-[calc(100%_-_1.5rem)] max-h-[78dvh] max-w-2xl translate-y-0 gap-0 p-0 sm:p-0"
      >
        <DialogTitle className="sr-only">{english ? "Search" : "खोजें"}</DialogTitle>
        <form
          onSubmit={submit}
          className="flex min-w-0 w-full items-center gap-3 border-b-2 border-rule pl-4 pr-12 py-3"
        >
          <Search className="h-5 w-5 text-primary" />
          <input
            autoFocus
            maxLength={120}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={english ? "Search news, cities or topics…" : "ख़बरें, शहर या विषय खोजें…"}
            aria-label={english ? "Search" : "खोजें"}
            className="min-w-0 flex-1 bg-transparent py-1 text-lg outline-hidden placeholder:text-muted-foreground"
          />
          <Button type="submit" className="shrink-0 px-3">
            {english ? "Search" : "खोजें"}
          </Button>
        </form>
        {q.trim() && (
          <ul className="max-h-80 overflow-y-auto p-2">
            {waiting && (
              <li role="status" className="p-3 animate-pulse">
                {english ? "Searching…" : "ख़बरें खोजी जा रही हैं…"}
              </li>
            )}
            {!waiting && publication.error && (
              <li role="alert" className="p-3 text-sm text-destructive">
                {english ? "Cannot load results." : "ख़बरें लोड नहीं हो सकीं।"}
              </li>
            )}
            {!waiting && !publication.error && results.length === 0 && (
              <li className="p-3 text-sm text-muted-foreground">
                {english
                  ? "No results. Try a different search."
                  : "कोई परिणाम नहीं मिला। दूसरा शब्द आज़माएँ।"}
              </li>
            )}
            {results.map((a) => (
              <li key={a.id}>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => go(canonicalSlug(a))}
                  className="flex h-auto w-full items-center justify-start gap-3 p-2 text-left whitespace-normal"
                >
                  {a.image && (
                    <img
                      src={a.image}
                      srcSet={a.imageSet}
                      sizes="64px"
                      alt=""
                      className="h-12 w-16 shrink-0 object-cover"
                    />
                  )}
                  <span className="text-sm font-semibold leading-snug">{a.title}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
