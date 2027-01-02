import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { version } from "../../package.json";
import { AboutAdmin } from "@/components/cms/workspace/AboutAdmin";
it("shows the package version, specified release date and repository organization", () => {
  render(<AboutAdmin />);
  expect(screen.getByText(version)).toBeVisible();
  expect(screen.getByText("1 January 2026")).toHaveAttribute("datetime", "2026-01-01");
  expect(screen.getByRole("link", { name: "EllowDigital" })).toHaveAttribute(
    "href",
    "https://github.com/EllowDigital",
  );
});
