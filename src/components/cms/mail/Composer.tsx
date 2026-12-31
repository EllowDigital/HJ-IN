import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { MediaPicker } from "../media/MediaPicker";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { mailStories, writeMail, type mailbox } from "@/lib/cms/mail.functions";
import { addresses, kinds, renderMail, type Mail, type Compose } from "@/lib/cms/mail";
const initial = { type: "doc", content: [{ type: "paragraph" }] };
export function Composer({
  current: m,
  options,
  close,
}: {
  current: Mail | null;
  options: Awaited<ReturnType<typeof mailbox>>;
  close: () => void;
}) {
  const c = m?.content;
  const draft = m?.state === "draft";
  const [id] = useState(() => (draft ? m.id : crypto.randomUUID()));
  const [lang, setLang] = useState<"hi" | "en">(m?.lang ?? "hi");
  const [kind, setKind] = useState<Compose["kind"]>(kinds.find((k) => k === m?.kind) ?? "direct");
  const [preview, setPreview] = useState(false),
    [subject, setSubject] = useState(m?.subject ?? ""),
    [signature, setSignature] = useState(c?.signature ?? "Hindustan Janmat");
  const [category, setCategory] = useState(c?.category ?? ""),
    [at, setAt] = useState("");
  const [recipients, setRecipients] = useState({
    to: draft ? (c?.to.join(", ") ?? "") : "",
    cc: draft ? (c?.cc.join(", ") ?? "") : "",
    bcc: draft ? (c?.bcc.join(", ") ?? "") : "",
  });
  const [attachment, setAttachment] = useState(m?.attachment ?? null),
    [selected, setSelected] = useState(c?.articles ?? []);
  const [term, setTerm] = useState("");
  const q = useDebouncedValue(term, 350);
  const stories = useQuery({
    queryKey: ["mail-stories", q, lang],
    queryFn: () => mailStories({ data: { q, lang } }),
  });
  const cache = useQueryClient();
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false } })],
    immediatelyRender: false,
    content: c?.body ? JSON.parse(c.body) : initial,
    editorProps: { attributes: { class: "hj-prose", "aria-label": "Message body" } },
  });
  const submit = useMutation({
    mutationFn: (operation: Compose["operation"]) =>
      writeMail({
        data: {
          id,
          version: draft ? m.updated_at : null,
          operation,
          kind,
          lang,
          subject,
          attachment,
          at: at ? new Date(at).toISOString() : null,
          content: {
            to: kind === "direct" ? addresses(recipients.to) : [],
            cc: kind === "direct" ? addresses(recipients.cc) : [],
            bcc: kind === "direct" ? addresses(recipients.bcc) : [],
            category: category || null,
            template: m?.kind === "template" ? m.id : (c?.template ?? null),
            body: JSON.stringify(editor?.getJSON()),
            signature,
            articles: selected,
          },
        },
      }),
    onSuccess: async (r, op) => {
      toast.success(
        op === "test"
          ? "Test queued to your own staff address."
          : op === "send"
            ? r.count + " deliveries queued."
            : op === "template"
              ? "Template version saved."
              : "Draft saved.",
      );
      if (op !== "test") close();
      await cache.invalidateQueries({ queryKey: ["mail"] });
    },
    onError: (e) => toast.error(e.message),
  });
  function markup() {
    try {
      return renderMail({
        lang,
        subject,
        signature,
        recipient: addresses(recipients.to)[0] ?? "reader@example.invalid",
        body: JSON.stringify(editor?.getJSON()),
        stories: selected.map(
          (n) =>
            stories.data?.find((a) => a.article_number === n) ?? {
              article_number: n,
              title: "Article #" + n,
            },
        ),
      });
    } catch {
      return "Check links and formatting.";
    }
  }
  const busy = submit.isPending || !editor || !subject.trim();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submit.isPending && window.confirm("Close without saving changes?")) close();
      }}
    >
      <DialogContent
        className="max-h-[94dvh] max-w-5xl overflow-y-auto"
        aria-describedby={undefined}
      >
        <DialogTitle>{draft ? "Edit draft" : "Compose"}</DialogTitle>
        <div className="hj-tools px-0">
          <select
            value={kind}
            aria-label="Message type"
            onChange={(e) => setKind(e.target.value as typeof kind)}
          >
            {kinds.map((k, i) => (
              <option key={k} value={k}>
                {
                  ["Direct email", "Daily digest", "Weekly digest", "Breaking alert", "Newsletter"][
                    i
                  ]
                }
              </option>
            ))}
          </select>
          <select
            aria-label="Edition"
            value={lang}
            onChange={(e) => {
              setLang(e.target.value as typeof lang);
              setSelected([]);
            }}
          >
            <option value="hi">हिन्दी</option>
            <option value="en">English</option>
          </select>
          <Button variant="outline" onClick={() => setPreview(!preview)}>
            {preview ? "Edit" : "Preview"}
          </Button>
        </div>
        {preview ? (
          <iframe
            sandbox=""
            className="w-full h-[50dvh] border"
            title="Message preview"
            srcDoc={markup()}
          />
        ) : (
          <div className="hj-split">
            <div className="hj-form">
              {kind === "direct" ? (
                (["to", "cc", "bcc"] as const).map((k) => (
                  <label key={k}>
                    {k.toUpperCase()}
                    <input
                      type="email"
                      multiple
                      value={recipients[k]}
                      placeholder="Comma-separated addresses"
                      onChange={(e) => setRecipients({ ...recipients, [k]: e.target.value })}
                    />
                  </label>
                ))
              ) : (
                <label>
                  Subscriber segment
                  <select value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="">General subscribers only</option>
                    {options.categories.map((x) => (
                      <option key={x.id} value={x.id}>
                        {lang === "hi" ? x.name_hi : x.name_en} + general
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Subject
                <input
                  maxLength={240}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </label>
              <div className="flex gap-1 flex-wrap">
                {editor && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => editor.chain().focus().toggleBold().run()}
                    >
                      Bold
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => editor.chain().focus().toggleItalic().run()}
                    >
                      Italic
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => editor.chain().focus().toggleBulletList().run()}
                    >
                      List
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                    >
                      Heading
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const href = window.prompt("HTTPS link");
                        if (href?.startsWith("https://"))
                          editor.chain().focus().setLink({ href }).run();
                      }}
                    >
                      Link
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => editor.chain().focus().insertContent("{{email}}").run()}
                    >
                      Recipient email
                    </Button>
                  </>
                )}
              </div>
              <EditorContent editor={editor} />
              <label>
                Signature
                <textarea value={signature} onChange={(e) => setSignature(e.target.value)} />
              </label>
            </div>
            <aside className="hj-form">
              <label>
                Send at · local time
                <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
              </label>
              <MediaPicker
                label="Image attachment"
                value={attachment}
                onChange={(a) => setAttachment(a?.id ?? null)}
              />
              <label>
                Published stories · {selected.length}/16
                <input
                  type="search"
                  placeholder="Title or number"
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-1">
                {selected.map((n) => (
                  <Button
                    size="sm"
                    key={n}
                    variant="outline"
                    onClick={() => setSelected(selected.filter((x) => x !== n))}
                  >
                    #{n} ×
                  </Button>
                ))}
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {stories.error
                  ? "Stories unavailable."
                  : stories.data?.map((a) => (
                      <label className="block" key={a.article_number}>
                        <input
                          type="checkbox"
                          disabled={selected.length >= 16 && !selected.includes(a.article_number)}
                          checked={selected.includes(a.article_number)}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [...selected, a.article_number]
                                : selected.filter((n) => n !== a.article_number),
                            )
                          }
                        />{" "}
                        {a.title}
                      </label>
                    ))}
              </div>
            </aside>
          </div>
        )}
        <div className="hj-tools sticky bottom-0 bg-background px-0">
          <Button variant="outline" disabled={busy} onClick={() => submit.mutate("draft")}>
            Save draft
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => submit.mutate("template")}>
            Save template version
          </Button>
          <Button
            variant="outline"
            disabled={busy || !options.ready}
            onClick={() => submit.mutate("test")}
          >
            Test to myself
          </Button>
          <Button
            disabled={busy || !options.ready || (kind !== "direct" && !options.marketing)}
            onClick={() => {
              if (
                window.confirm(
                  (at ? "Schedule" : "Queue") +
                    " this " +
                    (kind === "direct" ? "email" : "campaign for eligible subscribers") +
                    "?",
                )
              )
                submit.mutate("send");
            }}
          >
            {at ? "Schedule" : "Queue send"}
          </Button>
        </div>
        {submit.error && (
          <p className="text-destructive" role="alert">
            {submit.error.message}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
