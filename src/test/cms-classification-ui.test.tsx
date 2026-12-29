import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { ArticleClassification } from "@/components/cms/ArticleClassification";
import { CoverageFilter } from "@/components/news/CoverageFilter";
import type { CoverageLevel, CoverageLocation } from "@/lib/cms/classification";
const categories = [
  { id: "a", parent_id: null, name_en: "News", name_hi: "समाचार" },
  { id: "b", parent_id: "a", name_en: "Politics", name_hi: "राजनीति" },
  { id: "c", parent_id: null, name_en: "Sports", name_hi: "खेल" },
];
afterEach(cleanup);
function Editor() {
  const [primary, setPrimary] = useState("a"),
    [secondary, setSecondary] = useState<string[]>([]),
    [level, setLevel] = useState<CoverageLevel>("none"),
    [locations, setLocations] = useState<CoverageLocation[]>([]);
  return (
    <ArticleClassification
      lang="en"
      categories={categories}
      primary={primary}
      secondary={secondary}
      level={level}
      locations={locations}
      onCategories={(p, s) => {
        setPrimary(p);
        setSecondary(s);
      }}
      onCoverage={(l, s) => {
        setLevel(l);
        setLocations(s);
      }}
    />
  );
}
describe("Classification editor", () => {
  it("searches secondary categories in both languages and keeps the primary selected", () => {
    render(<Editor />);
    expect(screen.getByRole("checkbox", { name: "News · Primary" })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Search article categories" }), {
      target: { value: "राजनीति" },
    });
    expect(screen.getByRole("checkbox", { name: "News › Politics" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Sports" })).not.toBeInTheDocument();
  });
  it("removes the new primary from the secondary selection", () => {
    render(<Editor />);
    fireEvent.click(screen.getByRole("checkbox", { name: "News › Politics" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Primary category · required" }), {
      target: { value: "b" },
    });
    expect(screen.getByRole("checkbox", { name: "News › Politics · Primary" })).toBeDisabled();
    expect(screen.getByText("Secondary categories · optional (0/20)")).toBeInTheDocument();
  });
  it("shows only applicable fields and permits multiple countries", () => {
    render(<Editor />);
    fireEvent.change(screen.getByRole("combobox", { name: "Coverage level" }), {
      target: { value: "international" },
    });
    expect(screen.getByRole("textbox", { name: "Country · required" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "State · required" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add coverage location" }));
    expect(screen.getAllByRole("textbox", { name: "Country · required" })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Remove location 1" }));
    expect(screen.getAllByRole("textbox", { name: "Country · required" })).toHaveLength(1);
  });
  it("shows district and city for local coverage", () => {
    render(<Editor />);
    fireEvent.change(screen.getByRole("combobox", { name: "Coverage level" }), {
      target: { value: "local" },
    });
    expect(screen.getByRole("textbox", { name: "District · optional" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "City · required" })).toBeInTheDocument();
  });
});
describe("Coverage filtering", () => {
  it("applies fields together rather than sending a request for each typed character", () => {
    const change = vi.fn();
    render(<CoverageFilter value={{}} onChange={change} />);
    fireEvent.change(screen.getByLabelText("State"), {
      target: { value: "Uttar Pradesh" },
    });
    fireEvent.change(screen.getByLabelText("City"), {
      target: { value: "Lucknow" },
    });
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(change).toHaveBeenCalledExactlyOnceWith({ state: "Uttar Pradesh", city: "Lucknow" });
  });
});
