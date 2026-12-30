import { useEditor, useEditorState, EditorContent, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { MediaLibrary } from "./MediaLibrary";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Quote,
  Heading2,
  Link2,
  ImagePlus,
  Undo2,
  Redo2,
} from "lucide-react";

export function RichEditor({
  value,
  onChange,
  readOnly = false,
  uploadContext,
}: {
  value: JSONContent;
  onChange: (value: JSONContent) => void;
  readOnly?: boolean;
  uploadContext?: import("@/lib/cms/media").UploadContext;
}) {
  const [mediaOpen, setMediaOpen] = useState(false);
  const outgoing = useRef<JSONContent | null>(null);
  const editor = useEditor({
    extensions: [
      StarterKit,
      Image.extend({
        addAttributes() {
          return {
            ...this.parent?.(),
            mediaId: { default: null },
            caption: { default: "" },
            credit: { default: "" },
          };
        },
      }),
    ],
    content: value,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editable: !readOnly,
    onUpdate: ({ editor }) => {
      const next = editor.getJSON();
      outgoing.current = next;
      onChange(next);
    },
    editorProps: {
      attributes: {
        class: "cms-prose min-h-80 p-4 sm:p-6 outline-none",
        role: "textbox",
        lang: "hi",
        "data-placeholder": "यहां पूरी खबर लिखें",
        "aria-label": "Article Body",
        "aria-multiline": "true",
      },
    },
  });
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      Bold: current?.isActive("bold") ?? false,
      Italic: current?.isActive("italic") ?? false,
      Underline: current?.isActive("underline") ?? false,
      Heading: current?.isActive("heading", { level: 2 }) ?? false,
      "Bullet list": current?.isActive("bulletList") ?? false,
      "Ordered list": current?.isActive("orderedList") ?? false,
      Quote: current?.isActive("blockquote") ?? false,
      Link: current?.isActive("link") ?? false,
    }),
  });
  useEffect(() => {
    editor?.setEditable(!readOnly, false);
  }, [editor, readOnly]);
  useEffect(() => {
    if (value === outgoing.current) return;
    outgoing.current = null;
    if (editor && JSON.stringify(editor.getJSON()) !== JSON.stringify(value))
      editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);
  if (!editor)
    return (
      <Skeleton className="h-80 w-full" aria-label="Loading article editor" aria-busy="true" />
    );
  const tools = [
    { label: "Bold", icon: Bold, run: () => editor.chain().focus().toggleBold().run() },
    { label: "Italic", icon: Italic, run: () => editor.chain().focus().toggleItalic().run() },
    {
      label: "Underline",
      icon: Underline,
      run: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      label: "Heading",
      icon: Heading2,
      run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: "Bullet list",
      icon: List,
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: "Ordered list",
      icon: ListOrdered,
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
    { label: "Quote", icon: Quote, run: () => editor.chain().focus().toggleBlockquote().run() },
    {
      label: "Link",
      icon: Link2,
      run: () => {
        const url = window.prompt("HTTPS link");
        if (url && /^https:\/\//.test(url)) editor.chain().focus().setLink({ href: url }).run();
      },
    },
  ];
  return (
    <div className="border border-border rounded bg-background">
      {!readOnly && (
        <div className="editor-toolbar sm:sticky top-16 z-10 flex flex-wrap gap-1 border-b border-border bg-background p-2">
          {tools.map((tool) => (
            <Button
              key={tool.label}
              type="button"
              variant={
                active?.[tool.label as keyof NonNullable<typeof active>] ? "secondary" : "ghost"
              }
              size="icon"
              title={tool.label}
              aria-label={tool.label}
              aria-pressed={active?.[tool.label as keyof NonNullable<typeof active>] ?? false}
              onClick={tool.run}
            >
              <tool.icon />
            </Button>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="Undo"
            aria-label="Undo"
            onClick={() => editor.chain().focus().undo().run()}
          >
            <Undo2 />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="Redo"
            aria-label="Redo"
            onClick={() => editor.chain().focus().redo().run()}
          >
            <Redo2 />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="Insert image"
            aria-label="Insert image"
            onClick={() => setMediaOpen(true)}
          >
            <ImagePlus />
          </Button>
        </div>
      )}
      <div className="relative">
        <EditorContent editor={editor} />
      </div>
      <Dialog open={mediaOpen} onOpenChange={setMediaOpen}>
        <DialogContent className="max-h-[85vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Article body image</DialogTitle>
          </DialogHeader>
          <MediaLibrary
            imagesOnly
            uploadContext={uploadContext}
            onSelect={(asset) => {
              editor
                .chain()
                .focus()
                .insertContent({
                  type: "image",
                  attrs: {
                    mediaId: asset.id,
                    src: asset.url,
                    alt: asset.alt_text_hi ?? "",
                    caption: asset.caption_hi ?? "",
                    credit: asset.credit ?? "",
                  },
                })
                .run();
              setMediaOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
