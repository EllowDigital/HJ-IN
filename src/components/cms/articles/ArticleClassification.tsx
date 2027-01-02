import { TermChips } from "./TermChips";
import { termKey } from "@/lib/cms/taxonomy";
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

type CategoriesProps = {
  categories: CategoryNode[];
  primary: string;
  onCreate?: ((where: "primary" | "secondary", name?: string) => void) | undefined;
  secondary: string[];
  onCategories: (primary: string, secondary: string[]) => void;
};

export function PrimaryCategory({
  categories,
  primary,
  secondary,
  onCategories,
  onCreate,
}: CategoriesProps) {
  return (
    <Label className="grid gap-2">
      Primary category · required
      <select
        required
        name="category_id"
        value={primary}
        onChange={(e) =>
          e.target.value === "__create"
            ? onCreate?.("primary")
            : onCategories(e.target.value, secondaryCategories(e.target.value, secondary))
        }
        className="min-w-0 w-full border border-input bg-background p-2"
      >
        <option value="">समाचार की श्रेणी चुनें</option>
        {primary && !categories.some((c) => c.id === primary) && (
          <option disabled value={primary}>
            Inactive category · choose an active section
          </option>
        )}
        {onCreate && <option value="__create">+ Create New Category</option>}
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {categoryPath(categories, c.id)}
          </option>
        ))}
      </select>
    </Label>
  );
}

export function ArticleClassification({
  categories,
  primary,
  secondary,
  level,
  onCreate,
  locations,
  onCategories,
  onCoverage,
}: CategoriesProps & {
  level: CoverageLevel;
  locations: CoverageLocation[];
  onCoverage: (level: CoverageLevel, locations: CoverageLocation[]) => void;
}) {
  const [search, setSearch] = useState("");
  const fields = coverageFields(level);
  const filtered = categories.filter(
    (c) =>
      c.id !== primary &&
      !secondary.includes(c.id) &&
      termKey(categoryPath(categories, c.id)).includes(termKey(search)),
  );
  return (
    <div className="grid gap-4">
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">News coverage area</legend>
        <Label className="grid gap-2">
          Coverage level
          <select
            name="coverage_level"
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
              className="grid min-w-0 gap-3 border border-border rounded-xl p-3"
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
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">
          Secondary categories · optional ({secondary.length}/20)
        </legend>
        <TermChips
          ids={secondary}
          options={categories}
          remove={(id) =>
            onCategories(
              primary,
              secondary.filter((x) => x !== id),
            )
          }
        />
        <Input
          aria-label="Search article categories"
          placeholder="Search categories"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {onCreate && (
          <Button
            variant="outline"
            className="w-full"
            type="button"
            disabled={secondary.length >= 20}
            onClick={() => onCreate("secondary", search)}
          >
            + Create New Category
          </Button>
        )}
        <div className="max-h-44 overflow-y-auto rounded-lg border">
          {filtered.map((c) => (
            <button
              type="button"
              key={c.id}
              lang="hi"
              className="block w-full min-h-10 px-3 py-2 text-left text-sm break-words hover:bg-muted focus:bg-muted"
              disabled={secondary.length >= 20}
              onClick={() => {
                onCategories(primary, secondaryCategories(primary, [...secondary, c.id]));
                setSearch("");
              }}
            >
              {categoryPath(categories, c.id)}
            </button>
          ))}
          {!filtered.length && (
            <p className="p-2 text-sm text-muted-foreground">No matching categories.</p>
          )}
        </div>
      </fieldset>
    </div>
  );
}
