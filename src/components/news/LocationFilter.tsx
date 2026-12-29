import type { GeographicFilter } from "@/lib/cms/classification";
import { CoverageFilter } from "./CoverageFilter";
export function LocationFilter({
  state,
  city,
  country,
  district,
  coverage,
  onChange,
}: {
  state: string;
  city: string;
  country?: string;
  district?: string;
  coverage?: string;
  onChange: (next: GeographicFilter) => void;
}) {
  return (
    <CoverageFilter
      
      value={{
        state,
        city,
        ...(country ? { country } : {}),
        ...(district ? { district } : {}),
        ...(coverage ? { coverage } : {}),
      }}
      onChange={onChange}
    />
  );
}
