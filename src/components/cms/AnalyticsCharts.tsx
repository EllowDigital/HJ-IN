import { useId, useState } from "react";

type Entry = { date: string; value: number };
const dayLabel = new Intl.DateTimeFormat("en-IN", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const short = (date: string) => dayLabel.format(new Date(date + "T00:00:00Z"));
const format = (n: number) => n.toLocaleString("en-IN");

/** The analytics RPC returns sparse UTC days. Missing days carry zero recorded events. */
function timeline(from: string, to: string, events: Entry[]) {
  const values = new Map(events.map((row) => [row.date, row.value]));
  const days: Entry[] = [];
  for (let time = Date.parse(from); time <= Date.parse(to) && days.length <= 91; time += 86400000) {
    const date = new Date(time).toISOString().slice(0, 10);
    days.push({ date, value: values.get(date) ?? 0 });
  }
  return days;
}

export function DailyChart({
  title,
  unit,
  from,
  to,
  events,
  bars = false,
}: {
  title: string;
  unit: string;
  from: string;
  to: string;
  events: Entry[];
  bars?: boolean;
}) {
  const gradient = useId();
  const [day, setDay] = useState<number | null>(null);
  const points = timeline(from, to, events);
  const total = points.reduce((sum, item) => sum + item.value, 0);
  const peak = Math.max(0, ...points.map((row) => row.value));
  const high = Math.max(1, peak);
  const active = Math.min(day ?? points.findIndex((p) => p.value === peak), points.length - 1);
  const current = points[active];
  const width = 600 / Math.max(1, points.length);
  const x = (i: number) => width * (i + 0.5);
  const y = (v: number) => 180 - (165 * v) / high;
  const line = points.map(({ value }, i) => (i ? "L" : "M") + x(i) + "," + y(value)).join(" ");
  return (
    <section className="cms-panel report-chart p-4 sm:p-6" data-style={bars ? "bars" : "line"}>
      <h2 className="text-lg">{title}</h2>
      <div className="mt-3 flex flex-wrap gap-2 justify-between items-center">
        <div>
          <strong className="text-3xl tabular-nums">{format(total)}</strong>{" "}
          <span className="text-sm text-muted-foreground">{unit}</span>
        </div>
        {current && (
          <output className="chart-readout">
            {short(current.date)} · {format(current.value)} {unit}
          </output>
        )}
      </div>
      {current ? (
        <>
          <div className="chart-with-axis">
            <div className="chart-axis" aria-hidden>
              <span>{format(high)}</span>
              <span>{high > 1 && high % 2 === 0 ? format(high / 2) : ""}</span>
              <span>0</span>
            </div>
            <div
              className="trend-chart"
              onPointerMove={(event) => {
                if (event.pointerType !== "mouse") return;
                const rect = event.currentTarget.getBoundingClientRect();
                if (!rect.width) return;
                setDay(
                  Math.max(
                    0,
                    Math.min(
                      points.length - 1,
                      Math.floor(((event.clientX - rect.left) * points.length) / rect.width),
                    ),
                  ),
                );
              }}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                if (!rect.width) return;
                setDay(
                  Math.max(
                    0,
                    Math.min(
                      points.length - 1,
                      Math.floor(((event.clientX - rect.left) * points.length) / rect.width),
                    ),
                  ),
                );
              }}
            >
              <svg
                viewBox="0 0 600 186"
                preserveAspectRatio="none"
                role="img"
                aria-label={title + ", " + format(total) + " " + unit + ", peak " + format(peak)}
              >
                <defs>
                  <linearGradient id={gradient} x2="0" y2="1">
                    <stop offset="0%" stopColor="currentColor" stopOpacity=".2" />
                    <stop offset="100%" stopColor="currentColor" stopOpacity=".015" />
                  </linearGradient>
                </defs>
                {[0.25, 0.5, 0.75, 1].map((n) => (
                  <path
                    key={n}
                    d={"M0," + y(high * n) + "H600"}
                    stroke="#dfe6ef"
                    strokeDasharray="5 5"
                  />
                ))}
                {bars ? (
                  points.map((p, i) => (
                    <rect
                      key={p.date}
                      x={x(i) - Math.min(width * 0.37, 27)}
                      y={y(p.value)}
                      width={Math.min(width * 0.74, 54)}
                      height={180 - y(p.value)}
                      rx={Math.min(width * 0.1, 4)}
                      fill="currentColor"
                      opacity={active === i ? 1 : 0.68}
                    />
                  ))
                ) : (
                  <>
                    <path
                      d={line + " L" + x(points.length - 1) + ",180 L" + x(0) + ",180 Z"}
                      fill={"url(#" + gradient + ")"}
                    />
                    <path
                      d={line}
                      stroke="currentColor"
                      fill="none"
                      strokeWidth={2.6}
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                    {points.length <= 15 &&
                      points.map((p, i) => (
                        <circle
                          key={p.date}
                          cx={x(i)}
                          cy={y(p.value)}
                          r="4"
                          fill="white"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                      ))}
                  </>
                )}
                <line
                  x1={x(active)}
                  x2={x(active)}
                  y1={5}
                  y2={180}
                  stroke="currentColor"
                  strokeDasharray="4 5"
                />
                <circle
                  cx={x(active)}
                  cy={y(current.value)}
                  r="6"
                  fill="currentColor"
                  stroke="white"
                  strokeWidth="2"
                />
              </svg>
            </div>
          </div>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{short(from)}</span>
            {from !== to && <span>{short(to)}</span>}
          </div>
          {points.length > 1 && (
            <input
              type="range"
              className="w-full"
              min={0}
              max={points.length - 1}
              step={1}
              value={active}
              aria-label={title + " by date"}
              aria-valuetext={current.date + ", " + current.value + " " + unit}
              onChange={(e) => setDay(Number(e.target.value))}
            />
          )}
          {total === 0 && (
            <p className="text-sm text-muted-foreground">No recorded {unit} in this range.</p>
          )}
          <details className="mt-1 text-sm">
            <summary className="font-medium">Daily figures</summary>
            <div className="max-h-64 overflow-auto">
              <table className="w-full text-left">
                <thead>
                  <tr>
                    <th>Date (UTC)</th>
                    <th className="text-right capitalize">{unit}</th>
                  </tr>
                </thead>
                <tbody>
                  {points.map((p) => (
                    <tr key={p.date} className="border-t">
                      <td>{p.date}</td>
                      <td className="text-right tabular-nums">{format(p.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : (
        <p className="py-6 text-muted-foreground">No recorded {unit} in this range.</p>
      )}
    </section>
  );
}

export function RankedBars({ rows }: { rows: { id: string; label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((d) => d.value));
  return (
    <ol className="space-y-4">
      {rows.map((row) => (
        <li key={row.id}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 [overflow-wrap:anywhere]">{row.label}</span>
            <strong className="tabular-nums">{format(row.value)}</strong>
          </div>
          <div aria-hidden className="bg-secondary h-2 rounded-full mt-1.5">
            <div
              className="rounded-full h-full bg-[#3765a6]"
              style={{ width: (100 * row.value) / max + "%" }}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}
