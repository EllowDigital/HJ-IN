import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { publicationOptions } from "@/data/publication";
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
  const { data: label } = useQuery({
    ...publicationOptions(),
    select: (data) => data.categories.find((c) => c.slug === slug)?.name_hi ?? slug,
  });
  return (
    <Link
      to="/category/$slug"
      params={{ slug }}
      className={cn(
        variant === "solid"
          ? "inline-block rounded bg-primary px-2.5 py-1 text-sm font-semibold text-primary-foreground hover:bg-primary-deep"
          : "kicker hover:text-primary-deep",
        className,
      )}
    >
      {label ?? slug}
    </Link>
  );
}
