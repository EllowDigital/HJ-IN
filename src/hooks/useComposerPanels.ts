import { useWorkspacePreference } from "./useWorkspacePreference";
import { useEffect, useState } from "react";

export type ComposerSection = "details" | "coverage" | "media" | "seo";
type Panel = ComposerSection | "story" | "intro";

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
  social_media_id: ["seo", "button"],
  editorial: ["seo", '[aria-label="Canonical URL (HTTPS)"]'],
};

// The two columns stay mounted across breakpoint changes, including the Tiptap document.
export function useComposerPanels() {
  const [section, setSection] = useWorkspacePreference(
    "section",
    ["details", "coverage", "media", "seo"],
    "details",
  );
  const [body, setBody] = useWorkspacePreference("editor", ["story", "intro"], "story");
  const [pane, setPane] = useWorkspacePreference("pane", ["write", "settings"], "write");
  const [validation, setValidation] = useState<Panel | null>(null);
  const isWriting = validation === "story" || validation === "intro";
  const [focus, setFocus] = useState<{ selector: string } | null>(null);

  function reveal(field: string) {
    const target = targets[field];
    if (!target) return;
    const [panel, selector] = target;
    setValidation(panel);
    setFocus({ selector: "#article-" + panel + " " + selector });
  }
  useEffect(() => {
    if (!focus) return;
    const target = document.querySelector<HTMLElement>(focus.selector);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "center" });
  }, [focus]);

  return {
    section: validation && !isWriting ? validation : section,
    intro: isWriting ? validation === "intro" : body === "intro",
    writing: validation ? isWriting : pane === "write",
    setSection(next: ComposerSection) {
      setValidation(null);
      setSection(next);
      setPane("settings");
    },
    setIntro(next: boolean) {
      setValidation(null);
      setBody(next ? "intro" : "story");
      setPane("write");
    },
    setWriting(next: boolean) {
      setValidation(null);
      setPane(next ? "write" : "settings");
    },
    reveal,
  };
}
