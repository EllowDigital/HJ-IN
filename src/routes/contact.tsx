import { useState, useEffect, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { submitContact } from "@/lib/public-submissions.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { usePublication } from "@/data/publication";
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
  const { settings } = usePublication();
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
    } catch {
      setError("संदेश नहीं भेजा जा सका। जानकारी जाँचकर फिर कोशिश करें।");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="container-news py-10">
      <h1 className="section-rule mb-6 text-3xl font-extrabold">{"संपर्क करें"}</h1>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] lg:gap-20">
        <aside className="min-w-0">
          <p className="text-xl font-semibold">आपकी बात, न्यूज़रूम तक।</p>
          <p className="mt-3 max-w-md text-base leading-relaxed text-muted-foreground">
            किसी ख़बर के बारे में सुझाव, सुधार या अपने क्षेत्र की जानकारी साझा करने के लिए हमें लिखें।
          </p>
          <div className="mt-6 space-y-4 border-t border-border pt-5 text-sm">
            {settings?.contact_email && (
              <div>
                <p className="kicker">ईमेल</p>
                <a
                  className="mt-1 block break-all hover:text-primary"
                  href={`mailto:${settings.contact_email}`}
                >
                  {settings.contact_email}
                </a>
              </div>
            )}
            {settings?.contact_phone && (
              <div>
                <p className="kicker">फ़ोन</p>
                <p className="mt-1">{settings.contact_phone}</p>
              </div>
            )}
            {settings?.address && (
              <div>
                <p className="kicker">पता</p>
                <p className="mt-1">{settings.address}</p>
              </div>
            )}
          </div>
          <Link
            to="/"
            className="mt-7 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"
          >
            ← होम पर लौटें
          </Link>
        </aside>
        <div className="contact-reader">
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
              <Button disabled={pending || !startedAt}>{pending ? "भेज रहे हैं…" : "संदेश भेजें"}</Button>
            </form>
          )}
          <section
            id="privacy"
            className="mt-8 scroll-mt-24 border-t pt-4 text-sm leading-6 text-muted-foreground"
          >
            <h2 className="font-semibold text-foreground">गोपनीयता · Privacy</h2>
            <p>
              संपादकीय टीम आपके संदेश और ईमेल पते का उपयोग आपके अनुरोध पर कार्रवाई और उत्तर के लिए करती है।
              न्यूज़लेटर के लिए अलग से सहमति ली जाती है। सदस्यता समाप्त करने के लिए ईमेल में दिए गए लिंक का उपयोग
              करें।
            </p>
            <p lang="en" className="mt-2">
              The newsroom uses your message and email address to handle your enquiry. Newsletter
              consent is separate. Use the unsubscribe link in a newsletter to stop it. For a
              privacy request, use this form. Please leave out passwords and verification codes.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
