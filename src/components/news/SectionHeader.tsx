import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { sectionSharePath } from "@/lib/share";
import { ShareButton } from "./ShareButton";

export function SectionHeader({
  title,
  slug,
  share = false,
  viewAll = true,
  english = false,
}: {
  title: string;
  slug?: string | undefined;
  /** Adds a share button for this section's own page. */
  share?: boolean;
  viewAll?: boolean;
  english?: boolean;
}) {
  return (
    <div className="section-rule mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
      <h2 className="min-w-0 text-xl font-bold leading-relaxed">{title}</h2>
      {slug && (
        <div className="flex shrink-0 items-center gap-1">
          {share && (
            <ShareButton
              path={sectionSharePath(slug) + (english ? "?lang=en" : "")}
              title={title}
            />
          )}
          {viewAll && (
            <Link
              to="/category/$slug"
              params={{ slug }}
              search={english ? { lang: "en" } : {}}
              className="inline-flex min-h-10 items-center text-sm font-semibold text-primary hover:text-primary-deep"
            >
              {english ? "View all" : "सभी देखें"} <ChevronRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
