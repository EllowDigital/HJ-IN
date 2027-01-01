import { absoluteSiteUrl } from "@/lib/site-url";
import { placeLabel, placeKey } from "./locations";
import { cleanGeographicFilter, type GeographicFilter } from "@/lib/cms/classification";

type EditionPage = GeographicFilter & { page?: number; category?: string | undefined };
export function editionPath(path: string, english: boolean, selection: EditionPage = {}) {
  const params = new URLSearchParams();
  if (english) params.set("lang", "en");
  if (selection.category) params.set("category", selection.category);
  const geo = cleanGeographicFilter(selection);
  for (const key of ["country", "state", "district", "city", "coverage"] as const) {
    const value = geo[key];
    if (value) params.set(key, key === "coverage" ? value : placeKey(value));
  }
  if (selection.page && selection.page > 1) params.set("page", String(selection.page));
  return path + (params.size ? "?" + params.toString() : "");
}
export function editionLinks(
  path: string,
  english: boolean,
  enabled: boolean,
  selection: EditionPage = {},
) {
  const link = (en: boolean) => absoluteSiteUrl(editionPath(path, en, selection));
  return [
    { rel: "canonical", href: link(english) },
    ...(enabled
      ? [
          { rel: "alternate", hrefLang: "hi-IN", href: link(false) },
          { rel: "alternate", hrefLang: "en-IN", href: link(true) },
        ]
      : []),
  ];
}
export function regionTitle(geo: GeographicFilter, english: boolean) {
  return [
    ...new Set(
      [geo.city, geo.district, geo.state, geo.country].flatMap((v) =>
        v ? [english ? placeKey(v) : placeLabel(v)] : [],
      ),
    ),
  ].join(", ");
}
