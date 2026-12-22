const day = 86400000;
export type Counts = { date: string; count: number }[];

export function dailySeries(
  sources: Counts[],
  length: number,
  includeToday: boolean,
  now = new Date(),
) {
  const end = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() - (includeToday ? 0 : 1),
  );
  const dates = Array.from({ length }, (_, i) =>
    new Date(end - (length - 1 - i) * day).toISOString().slice(0, 10),
  );
  const rows = sources.map((source) => {
    const counts = new Map(source.map((d) => [d.date, d.count]));
    const values = dates.map((date) => counts.get(date));
    const known = values.filter((v) => v !== undefined);
    return {
      values,
      total: known.length ? known.reduce((a, b) => a + b, 0) : null,
      coverage: known.length,
    };
  });
  const points = dates.map((date, i) => {
    const values = rows.map((row) => row.values[i]);
    return {
      date,
      count:
        values.length && values.every((v) => v !== undefined)
          ? values.reduce((a, b) => a + b, 0)
          : null,
    };
  });
  return { rows, points };
}
