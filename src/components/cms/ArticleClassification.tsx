import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { indianStates, upCities, upDistricts, placeLabel, placeKey } from "@/data/locations";
import {
  categoryPath,
  secondaryCategories,
  coverageLevels,
  editorCoverageLabels,
  editorPlaceFields,
  coverageFields,
  normalizeLocations,
  emptyLocation,
  type CategoryNode,
  type CoverageLevel,
  type CoverageLocation,
} from "@/lib/cms/classification";

export function ArticleClassification({
  categories,

  primary,
  secondary,
  level,
  locations,
  onCategories,
  onCoverage,
}: {
  categories: CategoryNode[];

  primary: string;
  secondary: string[];
  level: CoverageLevel;
  locations: CoverageLocation[];
  onCategories: (primary: string, secondary: string[]) => void;
  onCoverage: (level: CoverageLevel, locations: CoverageLocation[]) => void;
}) {
  const [search, setSearch] = useState("");
  const fields = coverageFields(level);
  const filtered = categories.filter((c) =>
    [c.name_hi, categoryPath(categories, c.id)]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <section id="step-3" className="cms-panel editor-section min-w-0 space-y-5 p-4 sm:p-6">
      <div>
        <h2 className="editor-heading">
          <span>3</span>Categories and coverage
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose one primary category and any additional categories. Enter locations separately.
        </p>
      </div>
      <Label className="grid gap-2">
        Primary category · required
        <select
          value={primary}
          onChange={(e) =>
            onCategories(e.target.value, secondaryCategories(e.target.value, secondary))
          }
          className="min-w-0 w-full border border-input bg-background p-2"
        >
          <option value="">समाचार की श्रेणी चुनें</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {categoryPath(categories, c.id)}
            </option>
          ))}
        </select>
      </Label>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">
          Secondary categories · optional ({secondary.length}/20)
        </legend>
        <Input
          aria-label="Search article categories"
          placeholder="Search categories"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="max-h-52 overflow-y-auto border border-border p-3 space-y-2">
          {filtered.map((c) => (
            <Label key={c.id} className="flex min-h-10 items-center gap-3">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-primary"
                checked={c.id === primary || secondary.includes(c.id)}
                disabled={c.id === primary || (!secondary.includes(c.id) && secondary.length >= 20)}
                onChange={(e) =>
                  onCategories(
                    primary,
                    e.target.checked ? [...secondary, c.id] : secondary.filter((id) => id !== c.id),
                  )
                }
              />
              <span>
                {categoryPath(categories, c.id)}
                {c.id === primary ? " · Primary" : ""}
              </span>
            </Label>
          ))}
          {!filtered.length && (
            <p className="text-sm text-muted-foreground">No matching categories.</p>
          )}
        </div>
      </fieldset>
      <fieldset className="space-y-4 border-t border-border pt-4">
        <legend className="text-lg font-semibold">News coverage area</legend>
        <Label className="grid gap-2">
          Coverage level
          <select
            value={level}
            onChange={(e) => {
              const next = e.target.value as CoverageLevel;
              onCoverage(
                next,
                normalizeLocations(next, locations.length ? locations : [emptyLocation()]),
              );
            }}
            className="w-full border border-input bg-background p-2"
          >
            {coverageLevels.map((l) => (
              <option key={l} value={l}>
                {editorCoverageLabels[l]}
              </option>
            ))}
          </select>
        </Label>
        {level !== "none" &&
          locations.map((location, index) => (
            <fieldset
              key={index}
              className="grid min-w-0 gap-3 border border-border p-3 sm:grid-cols-2"
            >
              <legend className="px-1 text-sm font-semibold">Location {index + 1}</legend>
              {(["country", "state", "district", "city"] as const)
                .filter((key) => key === "country" || fields[key])
                .map((key) => (
                  <Label key={key} className="grid min-w-0 gap-2">
                    {editorPlaceFields[key]}
                    {key === "country" || key === "state" || key === "city" || level === "district"
                      ? " · required"
                      : " · optional"}
                    <Input
                      maxLength={80}
                      list={
                        key === "state" && placeKey(location.country) === "India"
                          ? "coverage-indian-states"
                          : key === "country"
                            ? "coverage-countries"
                            : key === "district" && placeKey(location.state) === "Uttar Pradesh"
                              ? "coverage-districts"
                              : key === "city" && placeKey(location.state) === "Uttar Pradesh"
                                ? "coverage-up-cities"
                                : undefined
                      }
                      placeholder="समाचार का स्थान चुनें"
                      lang="hi"
                      value={placeLabel(location[key])}
                      onChange={(e) =>
                        onCoverage(
                          level,
                          locations.map((l, i) =>
                            i === index
                              ? {
                                  ...l,
                                  [key]: e.target.value,
                                  ...(key === "state" ? { district: "", city: "" } : {}),
                                  ...(key === "country"
                                    ? { state: "", district: "", city: "" }
                                    : {}),
                                }
                              : l,
                          ),
                        )
                      }
                    />
                  </Label>
                ))}
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  onCoverage(
                    level,
                    locations.filter((_, i) => i !== index),
                  )
                }
                className="sm:col-span-2"
              >
                Remove location {index + 1}
              </Button>
            </fieldset>
          ))}
        {level !== "none" && (
          <Button
            type="button"
            variant="outline"
            disabled={locations.length >= 20}
            onClick={() => onCoverage(level, [...locations, emptyLocation()])}
          >
            Add coverage location
          </Button>
        )}
        <datalist id="coverage-countries">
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
        <datalist id="coverage-districts">
          {upDistricts.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <datalist id="coverage-indian-states">
          {indianStates.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <datalist id="coverage-up-cities">
          {upCities.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </fieldset>
    </section>
  );
}
