import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { publishedAuthors } from "@/data/authors.functions";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { Button } from "@/components/ui/button";

export function AuthorFilter({
  english,
  selected,
  onChange,
}: {
  english: boolean;
  selected: string | undefined;
  onChange: (id: string | undefined) => void;
}) {
  const lang = english ? "en" : "hi";
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const q = useDebouncedValue(term);
  const list = useQuery({
    queryKey: ["published-authors", lang, q, page],
    queryFn: () => publishedAuthors({ data: { lang, q, page } }),
    enabled: open,
    staleTime: 60000,
  });
  return (
    <details
      className="mb-4 max-w-xl rounded border p-3"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="font-semibold cursor-pointer">
        {english ? "Filter by author" : "लेखक चुनें"}
        {selected && (english ? " · Applied" : " · लागू")}
      </summary>
      <div className="space-y-3 mt-3">
        <input
          className="w-full border rounded p-2"
          type="search"
          maxLength={80}
          placeholder={english ? "Find a writer" : "लेखक का नाम"}
          aria-label={english ? "Find a writer" : "लेखक का नाम"}
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setPage(0);
          }}
        />
        {list.isError ? (
          <Button onClick={() => list.refetch()}>{english ? "Try again" : "फिर कोशिश करें"}</Button>
        ) : list.isPending || term !== q ? (
          <p role="status">{english ? "Loading authors…" : "लेखक खोज रहे हैं…"}</p>
        ) : !list.data.rows.length ? (
          <p>{english ? "No matching authors" : "कोई लेखक नहीं मिला"}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {list.data.rows.map((a) => (
              <Button
                key={a.id}
                variant={a.id === selected ? "default" : "outline"}
                aria-pressed={a.id === selected}
                className="whitespace-normal h-auto break-words max-w-full"
                onClick={() => onChange(a.id === selected ? undefined : a.id)}
              >
                {a.name}
              </Button>
            ))}
          </div>
        )}
        {(page > 0 || list.data?.more) && (
          <div className="flex justify-between">
            <Button variant="ghost" disabled={!page} onClick={() => setPage(page - 1)}>
              {english ? "Previous" : "पिछला"}
            </Button>
            <Button variant="ghost" disabled={!list.data?.more} onClick={() => setPage(page + 1)}>
              {english ? "Next" : "अगला"}
            </Button>
          </div>
        )}
      </div>
    </details>
  );
}
