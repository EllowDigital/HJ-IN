import type { JSONContent } from "@tiptap/react";

// Tiptap passes the visible text here for automatic links and the href for
// pasted anchors. Only web destinations may become clickable in a story.
export function articleLinkHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || /[\s\\\p{Cc}]/u.test(text)) return null;
  const explicit = /^(?:https?:)?\/\//i.test(text);
  const rest = text.replace(/^(?:https?:)?\/\//i, "");
  const authority = rest.split(/[/?#]/, 1)[0];
  if (!authority || authority.includes("@") || authority.includes("%")) return null;
  if (
    !explicit &&
    !/^(?:localhost|(?:[\p{L}\p{M}\p{N}-]+\.)+[\p{L}\p{M}\p{N}-]+)(?::\d+)?$/iu.test(authority)
  )
    return null;
  const href = "https://" + rest;
  try {
    const url = new URL(href);
    if (
      !url.hostname ||
      url.hostname.startsWith(".") ||
      url.hostname.includes("..") ||
      url.username ||
      url.password
    )
      return null;
    return href;
  } catch {
    return null;
  }
}

export function isSecureArticleLink(value: unknown): value is string {
  return (
    typeof value === "string" && value.startsWith("https://") && articleLinkHref(value) === value
  );
}

export const articleLinkOptions = {
  defaultProtocol: "https",
  openOnClick: false,
  isAllowedUri: (value: string) => articleLinkHref(value) !== null,
  shouldAutoLink: (value: string) => articleLinkHref(value) !== null,
};

// Copy only the affected nodes. A pasted email or unsupported destination
// loses its link mark, never its text, other formatting or media references.
export function prepareEditorLinks(node: JSONContent, depth = 0): JSONContent {
  if (depth > 20) return node;
  let result = node;
  if (node.marks?.some((mark) => mark.type === "link")) {
    const marks = node.marks.flatMap((mark) => {
      if (mark.type !== "link") return [mark];
      const href = articleLinkHref(mark.attrs?.["href"]);
      if (!href) return [];
      return [href === mark.attrs?.["href"] ? mark : { ...mark, attrs: { ...mark.attrs, href } }];
    });
    if (marks.length !== node.marks.length || marks.some((mark, i) => mark !== node.marks?.[i])) {
      result = { ...node, marks };
      if (!marks.length) delete result.marks;
    }
  }
  if (node.content) {
    const content = node.content.map((child) => prepareEditorLinks(child, depth + 1));
    if (content.some((child, i) => child !== node.content?.[i])) result = { ...result, content };
  }
  return result;
}
