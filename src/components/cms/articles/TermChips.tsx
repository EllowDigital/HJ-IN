import { termLanguage } from "@/lib/cms/taxonomy";
import { X } from "lucide-react";
type Option = { id: string; name_hi: string };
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
            <span lang={termLanguage(label)} className="break-all">
              {label}
            </span>
            <X aria-hidden size={15} className="shrink-0" />
          </button>
        );
      })}
    </div>
  );
}
