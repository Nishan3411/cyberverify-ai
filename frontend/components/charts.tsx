"use client";

import { type ReactNode, useState } from "react";

const f = (n: number) => Math.round(n * 100) / 100;

/** Title, optional legend, the plot, and the same numbers as a table for anyone who cannot use the plot. */
export function Figure({
  title, note, legend, head, rows, children,
}: {
  title: string; note?: ReactNode; legend?: { name: string; color: string; dashed?: boolean }[];
  head: string[]; rows: (string | number)[][]; children: ReactNode;
}) {
  return (
    <figure className="figure">
      <figcaption>
        <h3>{title}</h3>
        {note && <p>{note}</p>}
      </figcaption>
      {legend && legend.length > 1 && (
        <ul className="legend">
          {legend.map((item) => (
            <li key={item.name}>
              <svg width="18" height="10" aria-hidden="true">
                <line x1="1" x2="17" y1="5" y2="5" stroke={item.color} strokeWidth="3" strokeLinecap="round" />
              </svg>
              {item.name}
            </li>
          ))}
        </ul>
      )}
      {children}
      <details>
        <summary>Show as a table</summary>
        <DataTable head={head} rows={rows} />
      </details>
    </figure>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label={`Table: ${head.join(", ")}`}>
      <table>
        <thead><tr>{head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>{row.map((cell, column) => (column === 0 ? <th key={column} scope="row">{cell}</th> : <td key={column}>{cell}</td>))}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type IntervalRow = { name: string; value: number; low: number; high: number; strong?: boolean };

/** Point estimates with 95% intervals on a shared 0 to 100% axis. */
export function IntervalPlot({ rows, label }: { rows: IntervalRow[]; label: string }) {
  const [active, setActive] = useState<string | null>(null);
  return (
    <div className="intervals" role="img" aria-label={`${label}: ${rows.map((r) => `${r.name} ${Math.round(r.value * 100)}%`).join(", ")}`}>
      {rows.map((row) => (
        <div
          key={row.name} className={`interval${row.strong ? " strong" : ""}`}
          onPointerEnter={() => setActive(row.name)} onPointerLeave={() => setActive(null)}
        >
          <span className="interval-name">{row.name}</span>
          <span className="interval-track">
            <span className="whisker" style={{ left: `${row.low * 100}%`, width: `${(row.high - row.low) * 100}%` }} />
            <span className="dot" style={{ left: `${row.value * 100}%` }} />
            {active === row.name && (
              <span className="tip" style={{ left: `${Math.min(row.value * 100, 78)}%` }}>
                95% interval {(row.low * 100).toFixed(1)}% to {(row.high * 100).toFixed(1)}%
              </span>
            )}
          </span>
          <span className="interval-value">{(row.value * 100).toFixed(1)}%</span>
        </div>
      ))}
      <div className="interval axis" aria-hidden="true">
        <span />
        <span className="interval-track">
          {[0, 25, 50, 75, 100].map((tick) => <span key={tick} className="tick" style={{ left: `${tick}%` }}>{tick}%</span>)}
        </span>
        <span />
      </div>
    </div>
  );
}

export type Series = { name: string; color: string; points: { x: number; y: number; note?: string; weight?: number }[] };

/** Line chart on proportion axes, with a crosshair tooltip that lists every series at that x. */
export function LineChart({
  series, xTicks, xLabel, yLabel, yFrom = 0, diagonal = false, label, xFormat, spaced = false,
}: {
  series: Series[]; xTicks: number[]; xLabel: string; yLabel: string; yFrom?: number; diagonal?: boolean;
  label: string; xFormat: (x: number) => string; spaced?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 520, H = 300, left = 46, right = 14, top = 12, bottom = 42;
  const first = xTicks[0] ?? 0, last = xTicks[xTicks.length - 1] ?? 1;
  // Cut-offs such as 1, 3, 5, 10, 20 are ordered steps, so they get equal spacing.
  const px = (x: number) => {
    const share = spaced ? xTicks.indexOf(x) / (xTicks.length - 1) : (x - first) / (last - first);
    return f(left + 8 + share * (W - left - right - 16));
  };
  const py = (y: number) => f(top + (1 - (y - yFrom) / (1 - yFrom)) * (H - top - bottom));
  const xs = [...new Set(series.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b);
  const yTicks = yFrom === 0 ? [0, 0.25, 0.5, 0.75, 1] : [yFrom, yFrom + (1 - yFrom) / 2, 1];

  function move(clientX: number, box: DOMRect) {
    const at = ((clientX - box.left) / box.width) * W;
    setHover(xs.reduce((best, x) => (Math.abs(px(x) - at) < Math.abs(px(best) - at) ? x : best), xs[0] ?? 0));
  }

  const shown = hover === null ? [] : series.flatMap((s) => s.points.filter((p) => p.x === hover).map((p) => ({ ...p, name: s.name, color: s.color })));
  return (
    <div className="plot">
      <svg
        viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}
        onPointerMove={(event) => move(event.clientX, event.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setHover(null)}
      >
        {yTicks.map((tick) => (
          <g key={tick}>
            <line className="grid" x1={left} x2={W - right} y1={py(tick)} y2={py(tick)} />
            <text className="axis-text" x={left - 8} y={py(tick) + 4} textAnchor="end">{Math.round(tick * 100)}%</text>
          </g>
        ))}
        {xTicks.map((tick) => (
          <text key={tick} className="axis-text" x={px(tick)} y={H - bottom + 18} textAnchor="middle">{xFormat(tick)}</text>
        ))}
        <text className="axis-title" x={(left + W - right) / 2} y={H - 6} textAnchor="middle">{xLabel}</text>
        <text className="axis-title" transform={`translate(11 ${(top + H - bottom) / 2}) rotate(-90)`} textAnchor="middle">{yLabel}</text>
        {diagonal && <line className="reference" x1={px(Math.max(first, yFrom))} y1={py(Math.max(first, yFrom))} x2={px(1)} y2={py(1)} />}
        {hover !== null && <line className="crosshair" x1={px(hover)} x2={px(hover)} y1={top} y2={H - bottom} />}
        {series.map((s) => (
          <g key={s.name}>
            <polyline points={s.points.map((p) => `${px(p.x)},${py(p.y)}`).join(" ")} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {s.points.map((p) => (
              <circle key={p.x} cx={px(p.x)} cy={py(p.y)} r={p.weight ? 4 + Math.min(6, Math.sqrt(p.weight) * 0.8) : 4.5} fill={s.color} className="ring" />
            ))}
          </g>
        ))}
      </svg>
      {shown.length > 0 && hover !== null && (
        <div className="tooltip" style={{ left: `${(px(hover) / W) * 100}%` }} data-side={px(hover) > W / 2 ? "left" : "right"}>
          <strong>{xLabel} {xFormat(hover)}</strong>
          {shown.map((p) => (
            <span key={p.name}><i style={{ background: p.color }} />{p.name} <b>{(p.y * 100).toFixed(1)}%</b>{p.note && ` ${p.note}`}</span>
          ))}
        </div>
      )}
    </div>
  );
}
