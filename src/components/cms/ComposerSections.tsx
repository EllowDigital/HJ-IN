import { useEffect, useState } from "react";
import { Image, MapPin, Search, SlidersHorizontal } from "lucide-react";

const sections = [
  { id: "details", label: "Details", icon: SlidersHorizontal },
  { id: "coverage", label: "Coverage", icon: MapPin },
  { id: "media", label: "Media", icon: Image },
  { id: "seo", label: "SEO", icon: Search },
] as const;
type Section = (typeof sections)[number]["id"];
type Panel = Section | "story" | "intro";

const targets: Record<string, [Panel, string]> = {
  title: ["story", '[aria-label="Article Title"]'],
  content: ["story", '[aria-label="Article Body"]'],
  subtitle: ["intro", '[aria-label="Subtitle"]'],
  excerpt: ["intro", '[aria-label="Short Description"]'],
  summary: ["intro", '[aria-label="Article Summary"]'],
  category_id: ["details", '[name="category_id"]'],
  author_id: ["details", '[name="author_id"]'],
  scheduled_at: ["details", '[type="datetime-local"]'],
  locations: ["coverage", '[name="coverage_level"]'],
  secondary_categories: ["coverage", '[aria-label="Search article categories"]'],
  tags: ["coverage", '[name="tag"]'],
  slug: ["seo", '[aria-label="URL Slug"]'],
  seo_title: ["seo", '[aria-label="SEO Title"]'],
  seo_description: ["seo", '[aria-label="SEO Description"]'],
  video_id: ["media", "button"],
  featured_media_id: ["media", "button"],
  social_media_id: ["media", "button"],
};

// The two columns stay mounted across breakpoint changes, including the Tiptap document.
export function useComposerPanels() {
  const [section, setSection] = useState<Section>("details");
  const [intro, setIntro] = useState(false);
  const [writing, setWriting] = useState(true);
  const [focus, setFocus] = useState<{ selector: string } | null>(null);

  function reveal(field: string) {
    const target = targets[field];
    if (!target) return;
    const [panel, selector] = target;
    if (panel === "story" || panel === "intro") {
      setIntro(panel === "intro");
      setWriting(true);
    } else {
      setSection(panel);
      setWriting(false);
    }
    setFocus({ selector: "#article-" + panel + " " + selector });
  }
  useEffect(() => {
    if (!focus) return;
    const target = document.querySelector<HTMLElement>(focus.selector);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "center" });
  }, [focus]);

  return { section, setSection, intro, setIntro, writing, setWriting, reveal };
}

export function ComposerSections({
  active,
  onSelect,
}: {
  active: Section;
  onSelect: (section: Section) => void;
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
