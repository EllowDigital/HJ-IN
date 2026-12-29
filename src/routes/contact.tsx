import { useState, useEffect, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { submitContact } from "@/lib/public-submissions.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { absoluteSiteUrl } from "@/lib/site-url";
export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [
      { title: "संपर्क करें — हिन्दुस्तान जनमत" },
      { name: "description", content: "हिन्दुस्तान जनमत के संपादकीय विभाग से संपर्क करें।" },
      { property: "og:title", content: "हिन्दुस्तान जनमत से संपर्क" },
      {
        property: "og:description",
        content: "हिन्दुस्तान जनमत के संपादकीय विभाग को संदेश भेजें।",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: absoluteSiteUrl("/contact") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: absoluteSiteUrl("/contact") }],
  }),
  component: Contact,
});
function Contact() {
  const send = useServerFn(submitContact);
  const [startedAt, setStartedAt] = useState(0),
    [pending, setPending] = useState(false),
    [sent, setSent] = useState(false),
    [error, setError] = useState("");
  const [value, setValue] = useState({
    name: "",
    email: "",
    subject: "",
    message: "",
    website: "",
  });
  useEffect(() => setStartedAt(Date.now()), []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await send({ data: { ...value, startedAt } });
      setSent(true);

      setValue({ name: "", email: "", subject: "", message: "", website: "" });
    } catch { setError("संदेश नहीं भेजा जा सका। जानकारी जाँचकर फिर कोशिश करें।");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="container-news py-10">
      <h1 className="mb-8 text-3xl">{"संपर्क करें"}</h1>
      {sent ? (
        <p role="status" className="border-y border-border py-12">
          {"आपका संदेश प्राप्त हुआ। धन्यवाद।"}
        </p>
      ) : (
        <form onSubmit={submit} className="max-w-2xl space-y-5">
          {(["name", "email", "subject"] as const).map((field) => (
            <div key={field}>
              <Label htmlFor={`contact-${field}`}>
                {
                  {
                    name: "नाम",
                    email: "ईमेल",
                    subject: "विषय",
                  }[field]
                }
              </Label>
              <Input
                id={`contact-${field}`}
                type={field === "email" ? "email" : "text"}
                required
                maxLength={field === "name" ? 120 : field === "email" ? 254 : 200}
                value={value[field]}
                onChange={(event) => setValue({ ...value, [field]: event.target.value })}
                className="mt-2"
              />
            </div>
          ))}
          <div>
            <Label htmlFor="contact-message">{"संदेश"}</Label>
            <Textarea
              id="contact-message"
              required
              minLength={10}
              maxLength={5000}
              rows={7}
              value={value.message}
              onChange={(event) => setValue({ ...value, message: event.target.value })}
              className="mt-2"
            />
          </div>
          <div className="hidden" aria-hidden="true">
            <Input
              tabIndex={-1}
              autoComplete="off"
              aria-label="वेबसाइट"
              value={value.website}
              onChange={(event) => setValue({ ...value, website: event.target.value })}
            />
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button disabled={pending || !startedAt}>
            {pending
              ? "भेज रहे हैं…"
              : "संदेश भेजें"}
          </Button>
        </form>
      )}
    </div>
  );
}
