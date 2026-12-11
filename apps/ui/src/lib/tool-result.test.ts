import { expect, test } from "bun:test";

import { toolError, webSources } from "./tool-result";

test("toolError reads the string of an { error } result", () => {
  expect(toolError({ error: "boom" })).toBe("boom");
});

test("toolError writes a non-string error as JSON", () => {
  expect(toolError({ error: { code: 7 } })).toBe('{"code":7}');
});

test("toolError is undefined for a result with no error", () => {
  expect(toolError({ ok: true })).toBeUndefined();
  expect(toolError("error")).toBeUndefined();
  expect(toolError(null)).toBeUndefined();
  expect(toolError(undefined)).toBeUndefined();
});

test("webSources reads the results of a search", () => {
  expect(
    webSources({
      results: [
        { title: "One", url: "https://example.com/a" },
        { title: "Two", url: "http://docs.example.org/b" },
      ],
    }),
  ).toEqual([
    { title: "One", url: "https://example.com/a", host: "example.com" },
    { title: "Two", url: "http://docs.example.org/b", host: "docs.example.org" },
  ]);
});

test("webSources keeps only http and https links", () => {
  const sources = webSources({
    results: [
      { title: "x", url: "javascript:alert(1)" },
      { title: "y", url: "file:///etc/passwd" },
      { title: "z", url: "not a url" },
      { title: "ok", url: "https://example.com" },
    ],
  });
  expect(sources.map((source) => source.title)).toEqual(["ok"]);
});

test("webSources titles a result without a title by its host", () => {
  expect(webSources({ results: [{ url: "https://example.com/a" }] })).toEqual([
    { title: "example.com", url: "https://example.com/a", host: "example.com" },
  ]);
});

test("webSources is empty for an error or anything else", () => {
  expect(webSources({ error: "web_search_unavailable" })).toEqual([]);
  expect(webSources({})).toEqual([]);
  expect(webSources(undefined)).toEqual([]);
  expect(webSources({ results: "no" })).toEqual([]);
});
