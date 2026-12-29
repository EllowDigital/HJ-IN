import { Link } from "@tanstack/react-router";
import { usePublication } from "@/data/publication";
import { cn } from "@/lib/utils";

export function CategoryLabel({
  slug,
  variant = "text",
  className,
}: {
  slug: string;
  variant?: "text" | "solid";
  className?: string;
}) {
  const category = usePublication().categories.find((c) => c.slug === slug);
  const label = category ? (category.name_hi) : slug;
  return (
    <Link
      to="/category/$slug"
      params={{ slug }}
      className={cn(
        variant === "solid"
          ? "inline-block bg-primary px-2 py-0.5 text-xs font-bold tracking-wide text-primary-foreground hover:bg-primary-deep"
          : "kicker hover:text-primary-deep",
        className,
      )}
    >
      {label}
    </Link>
  );
}
