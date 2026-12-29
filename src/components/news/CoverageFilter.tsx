import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { indianStates, upCities } from "@/data/locations";
import {
  coverageLevels,
  coverageLabels,
  coverageFields,
  cleanGeographicFilter,
  type GeographicFilter,
  type CoverageLevel,
} from "@/lib/cms/classification";
export function CoverageFilter({
  value,
  onChange,
  lang = "en",
}: {
  value: GeographicFilter;
  onChange: (next: GeographicFilter) => void;
  lang?: "hi" | "en";
}) {
  const [draft, setDraft] = useState(value);
  const serialized = JSON.stringify(value);
  useEffect(() => setDraft(JSON.parse(serialized)), [serialized]);
  const hi = lang === "hi";
  const level = coverageLevels.includes(draft.coverage as CoverageLevel)
    ? (draft.coverage as CoverageLevel)
    : null;
  const fields = level ? coverageFields(level) : { state: true, district: true, city: true };
  const labels = {
    country: hi ? "देश" : "Country",
    state: hi ? "राज्य" : "State",
    district: hi ? "जिला" : "District",
    city: hi ? "शहर" : "City",
  };
  return (
    <form
      aria-label={hi ? "समाचार क्षेत्र फ़िल्टर" : "News coverage filters"}
      onSubmit={(e) => {
        e.preventDefault();
        onChange(cleanGeographicFilter(draft));
      }}
      className="mb-6 grid min-w-0 gap-3 border-y border-rule py-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      <label className="grid gap-1 text-xs font-semibold">
        {hi ? "समाचार क्षेत्र" : "Coverage"}
        <select
          className="h-10 min-w-0 w-full border border-input bg-background px-2 text-sm"
          value={draft.coverage ?? ""}
          onChange={(e) => {
            const next = e.target.value;
            const visible = next
              ? coverageFields(next as CoverageLevel)
              : { state: true, district: true, city: true };
            setDraft({
              ...draft,
              coverage: next,
              state: visible.state ? (draft.state ?? "") : "",
              district: visible.district ? (draft.district ?? "") : "",
              city: visible.city ? (draft.city ?? "") : "",
            });
          }}
        >
          <option value="">{hi ? "सभी क्षेत्र" : "All coverage levels"}</option>
          {coverageLevels.map((level) => (
            <option key={level} value={level}>
              {coverageLabels[level][lang]}
            </option>
          ))}
        </select>
      </label>
      {(["country", "state", "district", "city"] as const)
        .filter((key) => key === "country" || fields[key])
        .map((key) => (
          <label key={key} className="grid min-w-0 gap-1 text-xs font-semibold">
            {labels[key]}
            <Input
              maxLength={80}
              placeholder={hi ? "सभी" : "All"}
              value={draft[key] ?? ""}
              list={
                key === "state"
                  ? "filter-indian-states"
                  : key === "city" && draft.state === "Uttar Pradesh"
                    ? "filter-up-cities"
                    : undefined
              }
              onChange={(e) =>
                setDraft({
                  ...draft,
                  [key]: e.target.value,
                  ...(key === "state" ? { district: "", city: "" } : {}),
                  ...(key === "country" ? { state: "", district: "", city: "" } : {}),
                })
              }
            />
          </label>
        ))}
      <div className="flex flex-wrap items-end gap-2">
        <Button type="submit">{hi ? "फ़िल्टर लागू करें" : "Apply filters"}</Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setDraft({});
            onChange({});
          }}
        >
          {hi ? "फ़िल्टर हटाएँ" : "Clear coverage"}
        </Button>
      </div>
      <datalist id="filter-indian-states">
        {indianStates.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <datalist id="filter-up-cities">
        {upCities.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </form>
  );
}
