import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { IdBadge } from "./states";

test("IdBadge renders displayName at rest without leaking systemId into markup text", () => {
  const html = renderToStaticMarkup(
    <IdBadge label="Heating curve analyst" systemId="heating-curve-analyst" variant="secondary" />,
  );

  expect(html).toContain(">Heating curve analyst<");
  expect(html).not.toContain(">heating-curve-analyst<");
  expect(html).toContain('tabindex="0"');
  expect(html).toContain('title="heating-curve-analyst"');
  expect(html).not.toContain("font-mono");
});

test("IdBadge uses monospace and omits tabIndex when label already equals systemId", () => {
  const html = renderToStaticMarkup(
    <IdBadge
      label="stage--domu-agents--job-lcl"
      systemId="stage--domu-agents--job-lcl"
      variant="warm"
    />,
  );

  expect(html).toContain(">stage--domu-agents--job-lcl<");
  expect(html).toContain("font-mono");
  expect(html).not.toContain("tabindex=");
});

test("IdBadge preserves an explicit title tooltip alongside hover reveal", () => {
  const html = renderToStaticMarkup(
    <IdBadge
      label="Heating curve analyst"
      systemId="heating-curve-analyst"
      title="Analyzes Vaillant heating curves"
    />,
  );

  expect(html).toContain('title="Analyzes Vaillant heating curves"');
  expect(html).toContain('tabindex="0"');
});
