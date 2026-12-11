'use client';

import { useState } from 'react';

export interface HeatView {
  grid: number[][];
  max: number;
  total: number;
  /** "Fri 03:00 · 14 incidents" for every cell, same shape as grid. */
  titles: string[][];
  /** Where it peaks, already worded; empty when nothing happened. */
  busiest: string;
}

export interface IncidentsChartLabels {
  title: string;
  hourlySub: string;
  heatSub: string;
  hourly: string;
  heatmap: string;
  range7: string;
  range30: string;
  view: string;
  range: string;
  fewer: string;
  more: string;
  empty: string;
  basedOn: string;
  days: string[];
}

interface Props {
  hourly: number[];
  /** The hour each bucket starts at, "09", "10"… */
  hourLabels: string[];
  hourlyTitles: string[];
  heat: { 7: HeatView; 30: HeatView };
  labels: IncidentsChartLabels;
}

const SEGMENT = 'inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors sm:min-h-9';

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (next: T) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex gap-0.5 rounded-lg border border-line bg-canvas p-0.5">
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)} className={`${SEGMENT} ${value === key ? 'bg-raised text-ink' : 'text-muted hover:text-ink'}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

const LEVEL_OPACITY = [0.28, 0.45, 0.7, 1] as const;

/** Incidents over time, as bars per hour or as a weekday × hour heatmap. Drawn with SVG attributes: the CSP refuses inline styles. */
export function IncidentsChart({ hourly, hourLabels, hourlyTitles, heat, labels }: Props) {
  const [view, setView] = useState<'hourly' | 'heatmap'>('hourly');
  const [range, setRange] = useState<'7' | '30'>('7');
  const current = heat[range === '7' ? 7 : 30];
  const peak = Math.max(...hourly);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{labels.title}</h2>
          <p className="mt-0.5 text-sm text-muted">
            {view === 'hourly' ? labels.hourlySub : labels.heatSub}
            {view === 'heatmap' && current.busiest ? ` · ${current.busiest}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {view === 'heatmap' ? (
            <Segmented label={labels.range} value={range} options={[['7', labels.range7], ['30', labels.range30]] as const} onChange={setRange} />
          ) : null}
          <Segmented label={labels.view} value={view} options={[['hourly', labels.hourly], ['heatmap', labels.heatmap]] as const} onChange={setView} />
        </div>
      </div>

      {view === 'hourly' ? (
        <svg viewBox="0 0 720 210" role="img" aria-label={`${labels.title}: ${labels.hourlySub}`} className="mt-4 block h-auto w-full">
          {hourly.map((count, i) => {
            const height = peak === 0 ? 4 : Math.max(4, (count / peak) * 160);
            const isPeak = peak > 0 && count === peak;
            return (
              <rect key={i} x={i * 30} y={170 - height} width="24" height={height} rx="4" className="fill-brand-bar" fillOpacity={isPeak ? 1 : 0.38}>
                <title>{hourlyTitles[i]}</title>
              </rect>
            );
          })}
          {[0, 6, 12, 18, 23].map((i) => (
            <text key={i} x={i * 30 + 12} y="198" textAnchor="middle" fontSize="12" className="fill-muted font-mono">
              {`${hourLabels[i]}:00`}
            </text>
          ))}
        </svg>
      ) : current.total === 0 ? (
        <p className="py-16 text-center text-sm text-muted">{labels.empty}</p>
      ) : (
        <div className="mt-4">
          <svg viewBox="0 0 720 232" role="img" aria-label={`${labels.title}: ${labels.heatSub}`} className="block h-auto w-full">
            {current.grid.map((row, day) => (
              <g key={day}>
                <text x="0" y={day * 28 + 17} fontSize="12" className="fill-muted">
                  {labels.days[day]}
                </text>
                {row.map((count, hour) => {
                  const level = count === 0 || current.max === 0 ? 0 : Math.ceil((count / current.max) * 4);
                  return (
                    <rect key={hour} x={44 + hour * 28} y={day * 28} width="24" height="24" rx="5" className={level === 0 ? 'fill-raised' : 'fill-brand-bar'} {...(level > 0 && { fillOpacity: LEVEL_OPACITY[level - 1] })}>
                      <title>{current.titles[day]?.[hour]}</title>
                    </rect>
                  );
                })}
              </g>
            ))}
            {[0, 6, 12, 18, 23].map((hour) => (
              <text key={hour} x={44 + hour * 28 + 12} y="224" textAnchor="middle" fontSize="12" className="fill-muted font-mono">
                {String(hour).padStart(2, '0')}
              </text>
            ))}
          </svg>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>{labels.basedOn}</span>
            <span className="inline-flex items-center gap-1.5">
              {labels.fewer}
              <svg aria-hidden="true" width="84" height="12">
                <rect x="0" width="12" height="12" rx="3" className="fill-raised" />
                {LEVEL_OPACITY.map((opacity, i) => (
                  <rect key={i} x={18 + i * 16} width="12" height="12" rx="3" className="fill-brand-bar" fillOpacity={opacity} />
                ))}
              </svg>
              {labels.more}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
