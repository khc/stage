import { expect, test } from "bun:test";

import { summariseTemperatureHistory } from "./temperature-history";

const history = {
  stations: [
    {
      name: "Bema 1",
      modules: [
        {
          name: "Living",
          type: "NAMain",
          points: [
            { at: "2026-10-29T10:00:00.000Z", temperatureC: 20 },
            { at: "2026-10-29T11:00:00.000Z", temperatureC: null },
            { at: "2026-10-29T12:00:00.000Z", temperatureC: 21.04 },
          ],
        },
        {
          name: null,
          type: "NAModule1",
          points: [{ at: "2026-10-29T10:00:00.000Z", temperatureC: 4.2 }],
        },
        {
          name: "CO2 only",
          type: "NAModule4",
          points: [{ at: "2026-10-29T10:00:00.000Z", temperatureC: null }],
        },
      ],
    },
  ],
};

test("summarises each module with a reading: indoors, except the outdoor module", () => {
  expect(summariseTemperatureHistory(history)).toEqual([
    {
      station: "Bema 1",
      module: "Living",
      location: "indoor",
      samples: 2,
      from: "2026-10-29T10:00:00.000Z",
      to: "2026-10-29T12:00:00.000Z",
      latestC: 21,
      minC: 20,
      maxC: 21,
      meanC: 20.5,
    },
    {
      station: "Bema 1",
      module: "NAModule1",
      location: "outdoor",
      samples: 1,
      from: "2026-10-29T10:00:00.000Z",
      to: "2026-10-29T10:00:00.000Z",
      latestC: 4.2,
      minC: 4.2,
      maxC: 4.2,
      meanC: 4.2,
    },
  ]);
});

test("has nothing to summarise without stations", () => {
  expect(summariseTemperatureHistory({ stations: [] })).toEqual([]);
});

test("sorts points chronologically before computing from, to and latestC", () => {
  expect(
    summariseTemperatureHistory({
      stations: [
        {
          name: "Bema 1",
          modules: [
            {
              name: "Living",
              type: "NAMain",
              points: [
                { at: "2026-10-29T12:00:00.000Z", temperatureC: 21 },
                { at: "2026-10-29T10:00:00.000Z", temperatureC: 19 },
                { at: "2026-10-29T11:00:00.000Z", temperatureC: 20 },
              ],
            },
          ],
        },
      ],
    }),
  ).toEqual([
    expect.objectContaining({
      from: "2026-10-29T10:00:00.000Z",
      to: "2026-10-29T12:00:00.000Z",
      latestC: 21,
      minC: 19,
      maxC: 21,
      meanC: 20,
    }),
  ]);
});
