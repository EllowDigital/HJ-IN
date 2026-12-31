import type { GeographicFilter } from "@/lib/cms/classification";
import { CoverageFilter } from "./CoverageFilter";
export function LocationFilter({
  state,
  city,
  country,
  district,
  coverage,
  english = false,
  onChange,
}: {
  english?: boolean;
  state: string;
  city: string;
  country?: string;
  district?: string;
  coverage?: string;
  onChange: (next: GeographicFilter) => void;
}) {
  return (
    <details
      className="reader-filters"
      open={Boolean(state || city || country || district || coverage)}
    >
      <summary>
        {english ? "Filter by location" : "क्षेत्र से फ़िल्टर करें"}
        {[country, state, district, city].filter(Boolean).length > 0 &&
          " · " + [country, state, district, city].filter(Boolean).join(", ")}
      </summary>
      <CoverageFilter
        english={english}
        value={{
          state,
          city,
          ...(country ? { country } : {}),
          ...(district ? { district } : {}),
          ...(coverage ? { coverage } : {}),
        }}
        onChange={onChange}
      />
    </details>
  );
}
