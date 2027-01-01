import { useRouterState } from "@tanstack/react-router";
/** Content language belongs to the current URL or the resolved permanent story. */
export function useEdition() {
  return useRouterState({
    select: (s) => {
      const data = s.matches.at(-1)?.loaderData as { article?: { language?: string } } | undefined;
      return data?.article?.language === "en" ||
        (!data?.article && new URLSearchParams(s.location.searchStr).get("lang") === "en")
        ? ("en" as const)
        : ("hi" as const);
    },
  });
}
