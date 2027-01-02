import { cleanup, render, screen } from "@testing-library/react";
import { Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it } from "vitest";
import { ArticleBody } from "@/components/news/ArticleBody";
import { articleLinkHref, articleLinkOptions, prepareEditorLinks } from "@/lib/cms/article-links";
import { validateContent } from "@/lib/cms/content";

afterEach(cleanup);

function edited(text: string, html = false) {
  const editor = new Editor({
    extensions: [StarterKit.configure({ link: articleLinkOptions })],
    content: "<p></p>",
  });
  try {
    if (html) editor.view.pasteHTML(text, new Event("paste") as ClipboardEvent);
    else editor.commands.insertContent(text + " ");
    const doc = prepareEditorLinks(editor.getJSON());
    const blocks = doc.content ?? [];
    expect(validateContent(blocks)).toEqual([]);
    return blocks;
  } finally {
    editor.destroy();
  }
}

describe("HTTPS article links", () => {
  it.each([
    ["https://localhost:8080/", "https://localhost:8080/"],
    ["https://10.149.29.211:8080/", "https://10.149.29.211:8080/"],
    ["https://172.18.96.1:8080/", "https://172.18.96.1:8080/"],
    ["www.hindustanjanmat.com/news/1001", "https://www.hindustanjanmat.com/news/1001"],
    ["http://example.com/report?a=1#news", "https://example.com/report?a=1#news"],
  ])("handles Tiptap typing %s without a publishing error", (text, expected) => {
    const blocks = edited(text);
    expect(blocks[0]?.content?.[0]?.marks?.[0]?.attrs?.["href"]).toBe(expected);
  });
  it("recognizes explicit, protocol-relative and Hindi addresses without changing valid paths", () => {
    expect(articleLinkHref(" HTTPS://example.org/भारत?name=राय#आज ")).toBe(
      "https://example.org/भारत?name=राय#आज",
    );
    expect(articleLinkHref("//example.org/story")).toBe("https://example.org/story");
    expect(articleLinkHref("localhost:8080/news/123")).toBe("https://localhost:8080/news/123");
  });
  it("keeps email text without automatic mailto links", () => {
    const blocks = edited("desk@example.com");
    expect(blocks[0]?.content?.[0]?.text).toContain("desk@example.com");
    expect(blocks[0]?.content?.[0]?.marks).toBeUndefined();
  });
  it("preserves text and formatting in pasted articles and publishes only secure anchors", () => {
    const blocks = edited(
      '<p>खबर <a href="http://example.com/news"><strong>स्रोत</strong></a> <a href="mailto:desk@example.com">संपर्क</a> <a href="tel:+911234567890">फोन</a> <a href="javascript:alert(0)">पाठ</a></p>',
      true,
    );
    render(<ArticleBody blocks={blocks as Parameters<typeof ArticleBody>[0]["blocks"]} />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "स्रोत" })).toHaveAttribute(
      "href",
      "https://example.com/news",
    );
    expect(screen.getByText("स्रोत").closest("strong")).toBeTruthy();
    expect(document.body.textContent).toContain("संपर्क फोन पाठ");
  });
  it("repairs nested drafts without mutating existing text, media or other formatting", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [
        {
          type: "blockquote",
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  text: "Read",
                  marks: [
                    { type: "link", attrs: { href: "http://example.com/news", title: "Source" } },
                  ],
                },
                {
                  type: "text",
                  text: "Call",
                  marks: [{ type: "italic" }, { type: "link", attrs: { href: "tel:123" } }],
                },
              ],
            },
          ],
        },
        {
          type: "image",
          attrs: {
            mediaId: "11111111-1111-4111-8111-111111111111",
            src: "https://res.cloudinary.com/test/image.jpg",
          },
        },
      ],
    };
    const snapshot = JSON.stringify(doc);
    const prepared = prepareEditorLinks(doc);
    expect(JSON.stringify(doc)).toEqual(snapshot);
    expect(prepared.content?.[1]).toBe(doc.content?.[1]);
    expect(prepareEditorLinks(prepared)).toBe(prepared);
    const nodes = prepared.content?.[0]?.content?.[0]?.content;
    expect(nodes?.[0]?.marks?.[0]?.attrs).toEqual({
      href: "https://example.com/news",
      title: "Source",
    });
    expect(nodes?.[1]).toEqual({ type: "text", text: "Call", marks: [{ type: "italic" }] });
    expect(validateContent(prepared.content ?? [])).toEqual([
      "11111111-1111-4111-8111-111111111111",
    ]);
  });
  it.each([
    "javascript:alert(1)",
    "data:text/html,hi",
    "https://",
    "https:///host",
    "https://a@b.com/",
    "https://example.com\\@foo",
    "https://bad host/",
    "mailto:test@example.com",
    "https://example.com:99999/",
    null,
    123,
  ])("refuses malformed or unsafe hyperlinks %s at the server and public boundary", (href) => {
    expect(articleLinkHref(href)).toBeNull();
    const blocks = [
      { type: "text", text: "Link text", marks: [{ type: "link", attrs: { href } }] },
    ];
    expect(() => validateContent(blocks)).toThrow(/Article Body/);
    render(<ArticleBody blocks={blocks} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Link text")).toBeVisible();
  });
  it("rejects raw HTTP sent directly to the server", () => {
    expect(() =>
      validateContent([
        {
          type: "text",
          text: "unsafe",
          marks: [{ type: "link", attrs: { href: "http://example.com" } }],
        },
      ]),
    ).toThrow(/HTTPS/);
  });
});
