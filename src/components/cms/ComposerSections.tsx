import { Image, MapPin, Search, SlidersHorizontal } from "lucide-react";
import type { ComposerSection } from "@/hooks/useComposerPanels";

const sections = [
  { id: "details", label: "Details", icon: SlidersHorizontal },
  { id: "coverage", label: "Coverage", icon: MapPin },
  { id: "media", label: "Media", icon: Image },
  { id: "seo", label: "SEO", icon: Search },
] as const;

export function ComposerSections({
  active,
  onSelect,
}: {
  active: ComposerSection;
  onSelect: (section: ComposerSection) => void;
}) {
  return (
    <div className="composer-sections" role="group" aria-label="Article settings">
      {sections.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={active === id}
          aria-controls="article-options"
          onClick={() => onSelect(id)}
        >
          <Icon aria-hidden size={17} />
          {label}
        </button>
      ))}
    </div>
  );
}
