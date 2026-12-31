import { readPublication } from "./publication.server";
export const PAGE_SIZE = 12;
export async function searchPublication(filter: {
  q?: string;
  lang?: "hi" | "en" | undefined;
  author?: string | undefined;
  from?: string | undefined;
  until?: string | undefined;
  sort?: "latest" | "relevance" | undefined;
  category?: string;
  page: number;
  state?: string;
  city?: string;
  country?: string;
  district?: string;
  coverage?: string;
}) {
  return readPublication({ ...filter, pageSize: PAGE_SIZE });
}
