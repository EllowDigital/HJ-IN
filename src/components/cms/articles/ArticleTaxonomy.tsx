import { useState, useRef, useId, type Dispatch, type SetStateAction } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { categoryPath, secondaryCategories, type CategoryNode } from "@/lib/cms/classification";
import {
  matchingTerm,
  splitTags,
  termKey,
  termName,
  termSlug,
  validateTermName,
  type TermTable,
} from "@/lib/cms/taxonomy";
import { saveRecord } from "@/lib/cms/records.functions";
import { notifyPublicationChange } from "@/lib/public-cache";

type Option = { id: string; name_hi: string };
type Choices = { categories: CategoryNode[]; tags: Option[] };
type Target = "primary" | "secondary";
type Selection = Dispatch<SetStateAction<string[]>>;

export function TermChips({
  ids,
  options,
  remove,
  disabled = false,
}: {
  ids: string[];
  options: Option[];
  remove: (id: string) => void;
  disabled?: boolean;
}) {
  if (!ids.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {ids.map((id) => {
        const label =
          options.find((item) => item.id === id)?.name_hi ?? "Inactive · " + id.slice(0, 8);
        return (
          <button
            key={id}
            type="button"
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 py-1.5 pl-3 pr-2 text-sm text-primary hover:bg-primary/10"
            aria-label={"Remove " + label}
            disabled={disabled}
            onClick={() => remove(id)}
          >
            <span lang="hi" className="break-all">
              {label}
            </span>
            <X aria-hidden size={15} className="shrink-0" />
          </button>
        );
      })}
    </div>
  );
}

// Keep creation state above the four tab panels. A tab switch may unmount
// Coverage while a request is in progress.
export function useArticleTaxonomy(
  options: Choices | undefined,
  canCreate: boolean,
  primary: string,
  secondary: string[],
  tags: string[],
  setPrimary: (value: string) => void,
  setSecondary: Selection,
  setTags: Selection,
  changed: () => void,
) {
  const write = useServerFn(saveRecord);
  const client = useQueryClient();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [manual, setManual] = useState(false);
  const [description, setDescription] = useState("");
  const [order, setOrder] = useState("0");
  const [parent, setParent] = useState("");
  const [active, setActive] = useState(true);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [tagError, setTagError] = useState("");
  const [show, setShow] = useState(false);
  const inputId = useId();
  const categories = options?.categories ?? [],
    index = options?.tags ?? [];
  const suggestions = index
    .filter((t) => !tags.includes(t.id) && termKey(t.name_hi).includes(termKey(text)))
    .slice(0, 8);
  async function persist(table: TermTable, fields: Record<string, unknown>) {
    const row = await write({ data: { table, record: { ...fields, inline: true } } });
    if (row.kind !== "term") throw new Error("Unable to read the saved name. Try again.");
    if (row.is_active)
      client.setQueryData<Choices>(["article-options"], (old) => {
        if (!old || old[table].some((t) => t.id === row.id)) return old;
        return { ...old, [table]: [...old[table], row] };
      });
    if (!row.reused) {
      for (const key of ["cms-records", "cms-dashboard", "cms-category-options", "media-options"])
        void client.invalidateQueries({ queryKey: [key] });
      if (table === "categories") {
        notifyPublicationChange();
        void client.invalidateQueries({ queryKey: ["published-news"] });
      }
    }
    return row;
  }
  function open(which: Target, initial = "") {
    if (!canCreate || lock.current) return;
    setName(initial);
    setSlug(termSlug(initial));
    setManual(false);
    setDescription("");
    setOrder("0");
    setParent("");
    setActive(true);
    setError("");
    setTarget(which);
  }
  async function createCategory() {
    if (!target || lock.current || !canCreate) return;
    const validation = validateTermName(name);
    if (validation) {
      setError(validation);
      return;
    }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
      setError("Use lowercase Roman letters, digits and hyphens in the slug.");
      return;
    }
    if (description.trim() && !/[ऄ-ह]/u.test(description)) {
      setError("Write the description in Hindi.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const match = matchingTerm(categories, name);
      const row = match
        ? { ...match, is_active: true, reused: true }
        : await persist("categories", {
            name_hi: termName(name),
            slug,
            description_hi: description.trim() || null,
            display_order: Number(order),
            parent_id: parent || null,
            is_active: active,
          });
      if (!row.is_active)
        toast.success("Inactive category saved. Activate it to use it in articles.");
      else {
        if (target === "primary") {
          setPrimary(row.id);
          setSecondary((ids) => secondaryCategories(row.id, ids));
        } else if (row.id === primary) {
          setError("This is already the primary category.");
          return;
        } else setSecondary((ids) => secondaryCategories(primary, [...ids, row.id]));
        changed();
        toast.success(
          row.reused ? "Existing category selected." : "Category created and selected.",
        );
      }
      setTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Category could not be saved. Try again.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function addTags(raw: string, choice?: Option) {
    if (lock.current) return;
    const names = splitTags(raw);
    if (!names.length) return;
    const incoming = names
      .map((name) => ({ name, option: choice ?? matchingTerm(index, name) }))
      .filter((item) => !item.option || !tags.includes(item.option.id));
    if (incoming.length + tags.length > 50) {
      setTagError("Choose up to 50 tags.");
      return;
    }
    for (const item of incoming)
      if (!item.option) {
        const issue = validateTermName(item.name);
        if (issue || !canCreate) {
          setTagError(issue || "Choose an existing tag from the suggestions.");
          return;
        }
      }
    lock.current = true;
    setBusy(true);
    setTagError("");
    setShow(false);
    let completed = 0;
    try {
      for (const item of incoming) {
        const row =
          item.option ??
          (await persist("tags", {
            name_hi: item.name,
            slug: termSlug(item.name),
            is_active: true,
          }));
        setTags((ids) => (ids.includes(row.id) ? ids : [...ids, row.id]));
        changed();
        completed++;
      }
      setText("");
    } catch (err) {
      setText(
        incoming
          .slice(completed)
          .map((t) => t.name)
          .join(", "),
      );
      setTagError(err instanceof Error ? err.message : "Tag not saved. Try again.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const tagInput = (
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-2 text-sm font-semibold">
        समाचार टैग (Article Tags) · {tags.length}/50
      </legend>
      <TermChips
        ids={tags}
        options={index}
        disabled={busy}
        remove={(id) => {
          setTags((ids) => ids.filter((current) => current !== id));
          changed();
        }}
      />
      <div className="flex min-w-0 gap-1.5">
        <Input
          id={inputId}
          aria-label="समाचार टैग (Article Tags)"
          lang="hi"
          disabled={busy}
          autoComplete="off"
          placeholder="टैग लिखें और Enter दबाएँ (जैसे: उत्तर प्रदेश, लखनऊ, शिक्षा, राजनीति)"
          value={text}
          onFocus={() => setShow(true)}
          onChange={(event) => {
            const value = event.target.value;
            setText(value);
            setShow(true);
            setTagError("");
            if (!(event.nativeEvent as InputEvent).isComposing && /[,，]$/.test(value))
              void addTags(value);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") {
              setShow(false);
              return;
            }
            if (event.key === "Enter" || event.key === "," || event.key === "，") {
              event.preventDefault();
              void addTags(text);
            }
          }}
        />
        <Button
          size="sm"
          variant="outline"
          type="button"
          disabled={busy || !text.trim()}
          onClick={() => void addTags(text)}
        >
          {busy ? "Saving…" : tagError ? "Retry" : "Add"}
        </Button>
      </div>
      <small className="text-muted-foreground">
        {canCreate ? "Enter or comma adds a Hindi tag." : "Search and select an existing tag."}
      </small>
      {tagError && (
        <p role="alert" className="text-destructive text-sm">
          {tagError}
        </p>
      )}
      {show && suggestions.length > 0 && (
        <div className="max-h-44 overflow-auto rounded-lg border" aria-label="Tag suggestions">
          {suggestions.map((option) => (
            <button
              key={option.id}
              type="button"
              lang="hi"
              className="flex min-h-10 w-full items-center gap-2 break-all px-3 text-left text-sm hover:bg-muted focus:bg-muted"
              disabled={busy || tags.length >= 50}
              onClick={() => void addTags(option.name_hi, option)}
            >
              <Plus size={14} />
              {option.name_hi}
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
  const dialog = (
    <Dialog
      open={target !== null}
      onOpenChange={(v) => {
        if (!v && !busy) setTarget(null);
      }}
    >
      <DialogContent className="cms-controls max-w-md">
        <DialogHeader>
          <DialogTitle>Create new category</DialogTitle>
          <DialogDescription>
            Save to the category directory and select it as{" "}
            {target === "primary" ? "the primary category" : "a secondary category"}. Inactive
            categories stay unselected.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void createCategory();
          }}
        >
          <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm">
            <label className="grid gap-1">
              Category name · Hindi *
              <Input
                lang="hi"
                required
                maxLength={200}
                value={name}
                onChange={(ev) => {
                  setName(ev.target.value);
                  if (!manual) setSlug(termSlug(ev.target.value));
                }}
                placeholder="शिक्षा एवं रोजगार"
              />
            </label>
            <label className="grid gap-1">
              URL slug *
              <Input
                required
                maxLength={300}
                dir="ltr"
                value={slug}
                onChange={(ev) => {
                  setManual(!!ev.target.value);
                  setSlug(ev.target.value.toLowerCase().replace(/\s+/g, "-"));
                }}
              />
            </label>
            <label className="grid gap-1">
              Description · Hindi
              <Textarea
                rows={2}
                lang="hi"
                maxLength={2000}
                value={description}
                onChange={(ev) => setDescription(ev.target.value)}
              />
            </label>
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_7rem] gap-2">
              <label className="grid min-w-0 gap-1">
                Parent category
                <select
                  className="min-w-0 rounded-md border bg-background p-2"
                  value={parent}
                  onChange={(ev) => setParent(ev.target.value)}
                >
                  <option value="">Top level</option>
                  {categories.map((row) => (
                    <option key={row.id} value={row.id}>
                      {categoryPath(categories, row.id)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                Display order
                <Input
                  type="number"
                  required
                  value={order}
                  onChange={(ev) => setOrder(ev.target.value)}
                />
              </label>
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={active}
                onChange={(ev) => setActive(ev.target.checked)}
              />{" "}
              Active
            </label>
            {error && (
              <p className="text-destructive" role="alert">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTarget(null)}>
                Cancel
              </Button>
              <Button type="submit">{busy ? "Saving…" : "Save category"}</Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
  return {
    dialog,
    tagInput,
    open: canCreate ? open : undefined,
    busy,
    hasInput: !!text.trim() || !!target,
  };
}
