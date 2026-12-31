import { z } from "zod";
import { isReviewer, type StaffRole } from "./permissions";
export const seoSuggestionSchema = z
  .object({
    title: z.string().trim().min(1).max(70).regex(/[ऀ-ॿ]/),
    description: z.string().trim().min(1).max(170).regex(/[ऀ-ॿ]/),
  })
  .strict();

export function canSuggestSeo(role: StaffRole) {
  return isReviewer(role);
}
