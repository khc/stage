import { z } from "zod";

// The Netatmo module type of the outdoor module; every other module measures indoors.
const outdoorType = "NAModule1";

export const netatmoHistorySchema = z.object({
  stations: z.array(
    z.object({
      id: z.string().optional(),
      name: z.string(),
      modules: z.array(
        z.object({
          name: z.string().nullable(),
          type: z.string(),
          points: z.array(z.object({ at: z.string(), temperatureC: z.number().nullable() })),
        }),
      ),
    }),
  ),
});

const round = (value: number) => Math.round(value * 10) / 10;

// Per module, the temperatures of the history in a few numbers the model can quote without doing
// arithmetic on 24 points. Modules without a temperature reading are left out; nothing is interpolated.
export const summariseTemperatureHistory = (history: z.infer<typeof netatmoHistorySchema>) =>
  history.stations.flatMap((station) =>
    station.modules.flatMap((module) => {
      const readings = module.points
        .flatMap((point) =>
          point.temperatureC === null ? [] : [{ at: point.at, value: point.temperatureC }],
        )
        .toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.at.localeCompare(b.at));
      const first = readings.at(0);
      const last = readings.at(-1);
      if (!first || !last) return [];
      const values = readings.map((reading) => reading.value);
      return [
        {
          station: station.name,
          module: module.name ?? module.type,
          location: module.type === outdoorType ? ("outdoor" as const) : ("indoor" as const),
          samples: readings.length,
          from: first.at,
          to: last.at,
          latestC: round(last.value),
          minC: round(Math.min(...values)),
          maxC: round(Math.max(...values)),
          meanC: round(values.reduce((sum, value) => sum + value, 0) / values.length),
        },
      ];
    }),
  );
