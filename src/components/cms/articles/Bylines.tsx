import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { findBylines } from "@/lib/cms/articles.functions";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import {
  creditTypes,
  labels,
  type Credit,
  type AuthorOption,
  type Editorial,
} from "@/lib/cms/desk";
import { MediaPicker } from "@/components/cms/media/MediaPicker";
import { Button } from "@/components/ui/button";
export function Bylines({
  credits,
  authors,
  editable,
  language,
  onPick,
  onChange,
}: {
  credits: Credit[];
  authors: AuthorOption[];
  editable: boolean;
  language: "hi" | "en";
  onPick: (author: AuthorOption) => void;
  onChange: (v: Credit[]) => void;
}) {
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(0);
  const q = useDebouncedValue(term.trim());
  const directory = useQuery({
    queryKey: ["article-options", "bylines", q, page],
    queryFn: () => findBylines({ data: { q, page } }),
    enabled: editable && credits.length < 20,
    retry: false,
  });
  const label = (author?: AuthorOption) =>
    language === "en" ? author?.name_en || author?.name_hi : author?.name_hi;
  function order(items: Credit[]) {
    onChange(
      items.map((c, i) =>
        i === 0
          ? { ...c, kind: "primary", visible: true }
          : c.kind === "primary"
            ? { ...c, kind: "coauthor" }
            : c,
      ),
    );
  }
  function move(i: number, j: number) {
    if (!editable || i === j || !Number.isInteger(i) || !credits[i] || !credits[j]) return;
    const next = [...credits];
    next.splice(j, 0, ...next.splice(i, 1));
    order(next);
  }
  return (
    <fieldset className="hj-form">
      <legend>Public byline</legend>
      {credits.map((c, i) => {
        const a = authors.find((item) => item.id === c.id);
        return (
          <div
            key={c.id}
            className="rounded-lg border p-2 space-y-2"
            draggable={editable}
            onDragStart={(e) => e.dataTransfer.setData("application/byline", String(i))}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              move(parseInt(e.dataTransfer.getData("application/byline")), i);
            }}
          >
            <div className="flex items-center gap-2">
              {a?.photo ? (
                <img className="size-8 rounded-full object-cover" src={a.photo} alt="" />
              ) : (
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary">
                  {label(a)?.[0] ?? "?"}
                </span>
              )}
              <strong className="min-w-0 flex-1 break-words">
                {label(a) ?? "Inactive author"}
              </strong>
              {editable && (
                <>
                  {[
                    [-1, ArrowUp],
                    [1, ArrowDown],
                  ].map(([n, Icon]) => {
                    const Glyph = Icon as typeof ArrowUp;
                    return (
                      <Button
                        key={String(n)}
                        aria-label={n === 1 ? "Move down" : "Move up"}
                        disabled={!credits[i + Number(n)]}
                        size="icon"
                        variant="ghost"
                        onClick={() => move(i, i + Number(n))}
                      >
                        <Glyph />
                      </Button>
                    );
                  })}
                  <Button
                    aria-label="Remove credit"
                    size="icon"
                    variant="ghost"
                    onClick={() => order(credits.filter((x) => x.id !== c.id))}
                  >
                    <X />
                  </Button>
                </>
              )}
            </div>
            {i === 0 || !editable ? (
              <small className="capitalize">
                {c.kind} · {c.visible ? "Public" : "Internal"}
              </small>
            ) : (
              <div className="flex gap-2 items-center">
                <select
                  aria-label="Contribution"
                  value={c.kind}
                  onChange={(e) =>
                    onChange(
                      credits.map((item) =>
                        item === c ? { ...item, kind: e.target.value as Credit["kind"] } : item,
                      ),
                    )
                  }
                >
                  {creditTypes.slice(1).map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
                <label>
                  <input
                    type="checkbox"
                    checked={c.visible}
                    onChange={() =>
                      onChange(
                        credits.map((item) =>
                          item === c ? { ...item, visible: !item.visible } : item,
                        ),
                      )
                    }
                  />{" "}
                  Public
                </label>
              </div>
            )}
          </div>
        );
      })}
      {editable && credits.length < 20 ? (
        <>
          <input
            aria-label="Find an author"
            placeholder="Find an author"
            value={term}
            maxLength={140}
            onChange={(e) => {
              setPage(0);
              setTerm(e.target.value);
            }}
          />
          <select
            aria-label="Add byline"
            disabled={directory.isPending || q !== term.trim() || directory.isError}
            value=""
            onChange={(e) => {
              const picked = directory.data?.rows.find((a) => a.id === e.target.value);
              if (!picked || credits.some((c) => c.id === picked.id)) return;
              onPick(picked);
              setPage(0);
              order([...credits, { id: e.target.value, kind: "coauthor", visible: true }]);
              setTerm("");
            }}
          >
            <option value="" disabled>
              {credits.length ? "Add collaborator" : "Select primary author"}
            </option>
            {(directory.data?.rows ?? [])
              .filter((a) => !credits.some((c) => c.id === a.id))
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name_hi} {a.name_en}
                </option>
              ))}
          </select>
          {directory.isError ? (
            <Button type="button" variant="outline" onClick={() => directory.refetch()}>
              Retry loading authors
            </Button>
          ) : directory.isPending ? (
            <small role="status">Finding active authors…</small>
          ) : (
            !directory.data.rows.length && <small role="status">No active authors found.</small>
          )}
          {(page > 0 || directory.data?.more) && (
            <div className="flex justify-between">
              <Button
                type="button"
                variant="ghost"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                Previous authors
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={!directory.data?.more}
                onClick={() => setPage(page + 1)}
              >
                Next authors
              </Button>
            </div>
          )}
        </>
      ) : (
        !editable && (
          <p className="text-muted-foreground text-xs">
            {credits.length
              ? "Byline locked. Request collaborators from Review."
              : "Ask an administrator to link your author profile."}
          </p>
        )
      )}
    </fieldset>
  );
}
export function StoryExtras({
  value,
  onChange,
}: {
  value: Editorial;
  onChange: (v: Editorial) => void;
}) {
  const [related, setRelated] = useState(value.related.join(", "));
  return (
    <details className="hj-form">
      <summary>Sources, labels & gallery</summary>
      {(["caption", "alt", "source", "references", "canonical", "correction"] as const).map(
        (k, index) => (
          <label key={k}>
            {
              [
                "Cover caption",
                "Cover alt text",
                "Source",
                "Private references",
                "Canonical URL (HTTPS)",
                "Public correction",
              ][index]
            }
            <input value={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.value })} />
          </label>
        ),
      )}
      <label>
        Related article numbers
        <input
          placeholder="1012, 1044"
          value={related}
          onChange={(e) => {
            setRelated(e.target.value);
            onChange({
              ...value,
              related: [
                ...new Set(
                  e.target.value
                    .split(/[,\s]+/)
                    .filter(Boolean)
                    .map(Number),
                ),
              ],
            });
          }}
        />
      </label>
      {labels.map((l) => (
        <label key={l}>
          <input
            type="checkbox"
            checked={value.labels.includes(l)}
            onChange={(e) =>
              onChange({
                ...value,
                labels: e.target.checked
                  ? [...value.labels, l]
                  : value.labels.filter((x) => x !== l),
              })
            }
          />{" "}
          {l}
        </label>
      ))}
      {value.gallery.map((id, i) => (
        <MediaPicker
          key={id}
          value={id}
          label={"Photo " + (i + 1)}
          onChange={(asset) =>
            onChange({
              ...value,
              gallery: [
                ...new Set(
                  value.gallery.flatMap((x) => (x !== id ? [x] : asset ? [asset.id] : [])),
                ),
              ],
            })
          }
        />
      ))}
      {value.gallery.length < 24 && (
        <MediaPicker
          label="Add to gallery"
          value={null}
          onChange={(asset) => {
            if (asset && !value.gallery.includes(asset.id))
              onChange({ ...value, gallery: [...value.gallery, asset.id] });
          }}
        />
      )}
    </details>
  );
}
