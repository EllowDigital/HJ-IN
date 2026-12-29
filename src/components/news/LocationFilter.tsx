import { useLang } from "@/lib/use-lang";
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
  const { lang } = useLang();
  return (
    <CoverageFilter
      lang={lang}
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
