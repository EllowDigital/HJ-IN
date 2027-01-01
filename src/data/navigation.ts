import { categoryPath } from "@/lib/cms/classification";

type Section = {
  parent_id?: string | null;
  id: string;
  slug: string;
  name_hi: string;
};
export type SectionLink = { slug: string; label: string };

/** Only the active sections returned by the publication query belong in public navigation. */
export function getSectionLinks(sections: readonly Section[]): SectionLink[] {
  const seen = new Set(["latest"]);
  return sections.flatMap((section) => {
    if (!section.slug || seen.has(section.slug)) return [];
    seen.add(section.slug);
    return [{ slug: section.slug, label: categoryPath(sections, section.id) }];
  });
}
