import type { ReactNode } from "react";
import type { WorkspaceLayout } from "@/hooks/useWorkspacePreference";
import { Inbox, LayoutGrid, Table2, List, Rows4, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { articleStatusLabels } from "@/lib/cms/listing";

export function CMSPageHeader({
  title,
  description,
  actions,
  icon: Icon,
}: {
  title: string;
  icon?: LucideIcon | undefined;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="cms-page-heading mb-6">
      <div className="cms-heading-row">
        <div className="cms-page-title">
          {Icon && (
            <span className="cms-page-symbol">
              <Icon aria-hidden size={23} />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>
          </div>
        </div>
        {actions && <div className="cms-heading-actions">{actions}</div>}
      </div>
    </div>
  );
}

export function CMSPanel({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="cms-panel">
      <div className="cms-heading-row cms-panel-title">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{title}</h2>
          {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="cms-panel-content">{children}</div>
    </section>
  );
}

export function CMSEmptyState({
  title,
  description,
  action,
  icon: Icon = Inbox,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="flex flex-col items-center px-4 py-12 text-center">
      <span className="mb-4 grid size-12 place-items-center rounded-full bg-accent text-primary">
        <Icon className="size-5" />
      </span>
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ArticleStatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant={status === "published" ? "default" : status === "archived" ? "outline" : "secondary"}
      data-state={status}
      className="story-status whitespace-nowrap text-xs"
    >
      {articleStatusLabels[status] ?? status}
    </Badge>
  );
}

/** A single keyboard stop for a group of mutually exclusive views. */
export function CMSViewSwitch<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string; icon?: LucideIcon }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div className="cms-view-switch" role="radiogroup" aria-label={label}>
      {options.map(({ value: key, label: name, icon: Icon }, index) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-label={name}
          aria-checked={key === value}
          tabIndex={key === value ? 0 : -1}
          onClick={() => onChange(key)}
          onKeyDown={(event) => {
            const count = options.length;
            const directions: Record<string, number> = {
              ArrowRight: (index + 1) % count,
              ArrowDown: (index + 1) % count,
              ArrowLeft: (index + count - 1) % count,
              ArrowUp: (index + count - 1) % count,
              Home: 0,
              End: count - 1,
            };
            const next = directions[event.key];
            if (next === undefined || !options[next]) return;
            event.preventDefault();
            onChange(options[next].value);
            event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
          }}
        >
          {Icon && <Icon aria-hidden size={16} />}
          <span>{name}</span>
        </button>
      ))}
    </div>
  );
}

const layoutOptions = [
  { value: "grid", label: "Grid", icon: LayoutGrid },
  { value: "table", label: "Table", icon: Table2 },
  { value: "list", label: "List", icon: List },
  { value: "compact", label: "Compact", icon: Rows4 },
] as const;

export function LayoutSwitch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: WorkspaceLayout;
  onChange: (layout: WorkspaceLayout) => void;
}) {
  return <CMSViewSwitch label={label} options={layoutOptions} value={value} onChange={onChange} />;
}
