import { termLanguage } from "@/lib/cms/taxonomy";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { listPublicTags } from "@/data/search.functions";
import { Button } from "@/components/ui/button";

export function TagFilter({
  english,
  selected,
  onPick,
}: {
  english: boolean;
  selected: string | undefined;
  onPick: (slug?: string) => void;
}) {
  const [text, setText] = useState("");
  const [q, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const timer = setTimeout(
      () => setQuery(text.normalize("NFC").trim().replace(/\s+/gu, " ")),
      250,
    );
    return () => clearTimeout(timer);
  }, [text]);
  const tags = useQuery({
    queryKey: ["published-list", "tags", selected ?? null, selected ? "" : q],
    queryFn: () => listPublicTags({ data: selected ? { slug: selected } : { q } }),
    enabled: !!selected || open,
    staleTime: 30000,
    retry: false,
  });
  return (
    <div
      className="my-4 text-sm"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      {selected ? (
        <div className="flex flex-wrap items-center gap-2">
          <strong>{english ? "Topic" : "टैग"}</strong>
          <span lang={termLanguage(tags.data?.[0]?.name_hi ?? "")}>
            {tags.data?.[0]?.name_hi ??
              (tags.isPending ? "…" : english ? "Unavailable" : "उपलब्ध नहीं")}
          </span>
          <Button variant="outline" size="sm" onClick={() => onPick()}>
            {english ? "Remove tag" : "टैग हटाएँ"} ×
          </Button>
        </div>
      ) : (
        <label className="flex flex-wrap items-center gap-2">
          {english ? "Filter by tag" : "टैग से खोजें"}
          <input
            placeholder={english ? "e.g. SBI or Lucknow" : "जैसे लखनऊ या SBI"}
            className="min-w-0 max-w-full border bg-background p-2"
            value={text}
            maxLength={120}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
            }}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
            }}
          />
        </label>
      )}
      {open && !selected && (
        <div className="mt-2 flex flex-wrap gap-2" aria-live="polite">
          {tags.isFetching ? (
            english ? (
              "Searching…"
            ) : (
              "खोज जारी है…"
            )
          ) : tags.isError ? (
            <Button variant="outline" size="sm" onClick={() => tags.refetch()}>
              {english ? "Retry" : "पुनः खोजें"}
            </Button>
          ) : tags.data?.length ? (
            tags.data.map((t) => (
              <button
                type="button"
                key={t.slug}
                className="rounded-full border px-3 py-2 text-primary hover:bg-primary/5"
                lang={termLanguage(t.name_hi)}
                onClick={() => {
                  onPick(t.slug);
                  setText("");
                  setOpen(false);
                }}
              >
                {t.name_hi}
              </button>
            ))
          ) : english ? (
            "No tags found"
          ) : (
            "कोई टैग नहीं मिला"
          )}
        </div>
      )}
    </div>
  );
}
