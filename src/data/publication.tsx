import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { getPublication, getEnglishPublication } from "./publication.functions";
import { listPublished } from "./search.functions";

export const publicationOptions = (english = false) =>
  queryOptions({
    queryKey: english ? ["published-news", "en"] : ["published-news"],
    queryFn: () => (english ? getEnglishPublication() : getPublication()),
    staleTime: 20_000,
    refetchOnWindowFocus: true,
  });

/** Suggestions, searches and section pages share results for the same filters. */
export const publishedListOptions = (data: Parameters<typeof listPublished>[0]["data"]) =>
  queryOptions({
    queryKey: ["published-list", data],
    queryFn: () => listPublished({ data }),
    staleTime: 10_000,
    gcTime: typeof window === "undefined" ? Infinity : 180_000,
    retry: false,
    refetchOnWindowFocus: true,
  });

export function usePublication(english = false) {
  return useSuspenseQuery(publicationOptions(english)).data;
}
