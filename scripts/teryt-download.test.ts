import { expect, test } from "bun:test";

import { datasets, downloadDataset, parseFormFields, selectDatasets } from "./teryt-download";

const page = `
<form method="post" action="./pliki_pelne.aspx" id="form1">
<input type="hidden" name="__EVENTTARGET" id="__EVENTTARGET" value="" />
<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="/wEPDwU+abc/def==" />
<input name="ctl00$body$TBData" type="text" value="06 grudnia 2026" id="ctl00_body_TBData" />
<input type="submit" name="ctl00$body$Other" value="Go" />
<input type="hidden" name="note" value="a &amp; b &quot;c&quot;" />
</form>`;

const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);

test("parseFormFields returns the hidden and text inputs with decoded values", () => {
  expect(parseFormFields(page)).toEqual({
    __EVENTTARGET: "",
    __VIEWSTATE: "/wEPDwU+abc/def==",
    ctl00$body$TBData: "06 grudnia 2026",
    note: 'a & b "c"',
  });
});

test("downloadDataset posts the page's fields with the dataset's postback target", async () => {
  const requests: { method: string; body?: string }[] = [];
  const fetchFn = (async (_url: string, init?: RequestInit) => {
    requests.push({ method: init?.method ?? "GET", body: init?.body?.toString() });
    if (init?.method !== "POST") return new Response(page);
    return new Response(zip, { headers: { "content-type": "application/zip" } });
  }) as unknown as typeof fetch;
  const terc = datasets.find((dataset) => dataset.name === "terc")!;

  const bytes = await downloadDataset("https://example.test/page.aspx", terc, fetchFn);

  expect([...bytes]).toEqual([...zip]);
  expect(requests.map((request) => request.method)).toEqual(["GET", "POST"]);
  const body = new URLSearchParams(requests[1]!.body);
  expect(body.get("__EVENTTARGET")).toBe("ctl00$body$BTERCUrzedowyPobierz");
  expect(body.get("__VIEWSTATE")).toBe("/wEPDwU+abc/def==");
  expect(body.get("ctl00$body$TBData")).toBe("06 grudnia 2026");
});

test("downloadDataset rejects a response that is not a ZIP", async () => {
  const fetchFn = (async (_url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? new Response("<html>login</html>", { headers: { "content-type": "text/html" } })
      : new Response(page)) as unknown as typeof fetch;
  await expect(downloadDataset("https://example.test", datasets[0]!, fetchFn)).rejects.toThrow(
    "expected a ZIP",
  );
});

test("downloadDataset rejects a ZIP content type without the ZIP signature", async () => {
  const fetchFn = (async (_url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? new Response("not a zip", { headers: { "content-type": "application/zip" } })
      : new Response(page)) as unknown as typeof fetch;
  await expect(downloadDataset("https://example.test", datasets[0]!, fetchFn)).rejects.toThrow(
    "expected a ZIP",
  );
});

test("downloadDataset fails when the page is not served", async () => {
  const fetchFn = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch;
  await expect(downloadDataset("https://example.test", datasets[0]!, fetchFn)).rejects.toThrow(
    "HTTP 503",
  );
});

test("selectDatasets returns all four datasets, or the named ones in order", () => {
  expect(selectDatasets(undefined).map((dataset) => dataset.name)).toEqual([
    "wmrodz",
    "terc",
    "simc",
    "ulic",
  ]);
  expect(selectDatasets("simc,terc").map((dataset) => dataset.name)).toEqual(["simc", "terc"]);
});

test("selectDatasets rejects an unknown dataset name", () => {
  expect(() => selectDatasets("terc,nts")).toThrow("Unknown dataset: nts");
});
