import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { register } from "@/lib/cms/mail.functions";
import { Button } from "@/components/ui/button";
export function Newsletter({
  categories,
  english,
}: {
  english: boolean;
  categories: { id: string; name_hi: string; name_en: string }[];
}) {
  const [email, setEmail] = useState(""),
    [lang, setLang] = useState<"hi" | "en">(english ? "en" : "hi"),
    [topics, setTopics] = useState<string[]>([]);
  const request = useMutation({
    mutationFn: () => register({ data: { email, lang, categories: topics } }),
  });
  return (
    <section className="container-news border-b border-white/25 py-6">
      <h2 className="text-xl font-bold">
        {english ? "Newsletter preferences" : "न्यूज़लेटर की सदस्यता"}
      </h2>
      {request.isSuccess ? (
        <p role="status">
          {english
            ? "Check your inbox for a confirmation link if eligible."
            : "पुष्टि के लिए अपना ईमेल देखें।"}
        </p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            request.mutate();
          }}
        >
          <div className="hj-tools px-0 border-0">
            <input
              type="email"
              autoComplete="email"
              required
              placeholder="Email"
              aria-label="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <select
              value={lang}
              aria-label="Newsletter language"
              onChange={(e) => setLang(e.target.value as typeof lang)}
            >
              <option value="hi">हिन्दी</option>
              <option value="en">English</option>
            </select>
            <Button disabled={request.isPending}>
              {english ? "Subscribe or update" : "सदस्यता लें या बदलें"}
            </Button>
          </div>
          <details>
            <summary>{english ? "Topics · all by default" : "विषय चुनें · डिफ़ॉल्ट सभी"}</summary>
            <div className="flex flex-wrap gap-4 py-3">
              {categories.map((c) => (
                <label key={c.id}>
                  <input
                    type="checkbox"
                    checked={topics.includes(c.id)}
                    onChange={(e) =>
                      setTopics(
                        e.target.checked ? [...topics, c.id] : topics.filter((x) => x !== c.id),
                      )
                    }
                  />{" "}
                  {lang === "en" ? c.name_en : c.name_hi}
                </label>
              ))}
            </div>
          </details>
          <small>
            {english
              ? "Confirm by email. Unsubscribe from any issue."
              : "ईमेल से पुष्टि करें। किसी भी अंक से सदस्यता समाप्त करें।"}
          </small>
          {request.error && <p role="alert">{request.error.message}</p>}
        </form>
      )}
    </section>
  );
}
