import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  indianStates,
  upCities,
  upDistricts,
  placeLabel,
  placeKey,
  placeFields,
} from "@/data/locations";
import {
  editorPlaceFields,
  editorCoverageLabels,
  coverageLevels,
  coverageLabels,
  coverageFields,
  cleanGeographicFilter,
  type GeographicFilter,
  type CoverageLevel,
} from "@/lib/cms/classification";
export function CoverageFilter({
  value,
  staff = false,
  english = staff,
  onChange,
}: {
  value: GeographicFilter;
  staff?: boolean;
  english?: boolean;
  onChange: (next: GeographicFilter) => void;
}) {
  const [draft, setDraft] = useState(value);
  const serialized = JSON.stringify(value);
  useEffect(() => setDraft(JSON.parse(serialized)), [serialized]);

  const level = coverageLevels.includes(draft.coverage as CoverageLevel)
    ? (draft.coverage as CoverageLevel)
    : null;
  const fields = level ? coverageFields(level) : { state: true, district: true, city: true };
  const labels = english ? editorPlaceFields : placeFields;
  return (
    <form
      aria-label={english ? "News coverage filters" : "समाचार क्षेत्र फ़िल्टर"}
      onSubmit={(e) => {
        e.preventDefault();
        onChange(cleanGeographicFilter(draft));
      }}
      className="mb-6 grid min-w-0 gap-3 border-y border-rule py-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      <label className="grid gap-1 text-xs font-semibold">
        {english ? "Coverage" : "समाचार क्षेत्र"}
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
              country: next === "none" ? "" : draft.country,
              state: visible.state ? (draft.state ?? "") : "",
              district: visible.district ? (draft.district ?? "") : "",
              city: visible.city ? (draft.city ?? "") : "",
            });
          }}
        >
          <option value="">{english ? "All coverage levels" : "सभी क्षेत्र"}</option>
          {coverageLevels.map((level) => (
            <option key={level} value={level}>
              {english ? editorCoverageLabels[level] : coverageLabels[level]}
            </option>
          ))}
        </select>
      </label>
      {(["country", "state", "district", "city"] as const)
        .filter((key) => level !== "none" && (key === "country" || fields[key]))
        .map((key) => (
          <label key={key} className="grid min-w-0 gap-1 text-xs font-semibold">
            {labels[key]}
            <Input
              maxLength={80}
              placeholder={english ? "All" : "सभी"}
              value={placeLabel(draft[key])}
              list={
                key === "state"
                  ? "filter-indian-states"
                  : key === "country"
                    ? "filter-countries"
                    : key === "district" && placeKey(draft.state ?? "") === "Uttar Pradesh"
                      ? "filter-districts"
                      : key === "city" && placeKey(draft.state ?? "") === "Uttar Pradesh"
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
        <Button type="submit">{english ? "Apply filters" : "फ़िल्टर लागू करें"}</Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setDraft({});
            onChange({});
          }}
        >
          {english ? "Clear coverage" : "फ़िल्टर हटाएँ"}
        </Button>
      </div>
      <datalist id="filter-countries">
        {[
          "भारत",
          "नेपाल",
          "भूटान",
          "पाकिस्तान",
          "बांग्लादेश",
          "श्रीलंका",
          "चीन",
          "अमेरिका",
          "ब्रिटेन",
          "रूस",
          "जापान",
          "ऑस्ट्रेलिया",
        ].map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <datalist id="filter-districts">
        {upDistricts.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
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
