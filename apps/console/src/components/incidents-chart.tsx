'use client';

import { useState, type PointerEvent } from 'react';
import { tooltipBox } from '@/lib/chart-tooltip';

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

/** What the pointer is over: a bar by hour, or a cell by weekday and hour. */
type Hover = { kind: 'hourly'; hour: number } | { kind: 'heat'; day: number; hour: number } | null;

/** The label that follows the pointer, drawn inside the SVG so it needs no inline style. */
function Tooltip({ text, centerX, top, bottom, viewWidth }: { text: string; centerX: number; top: number; bottom: number; viewWidth: number }) {
  const box = tooltipBox({ centerX, top, bottom, text, viewWidth });
  return (
    <g pointerEvents="none" role="presentation">
      <rect x={box.x} y={box.y} width={box.width} height={box.height} rx="6" className="fill-raised stroke-line-strong" />
      <text x={box.x + box.width / 2} y={box.y + box.height / 2 + 4} textAnchor="middle" fontSize="12" className="fill-ink">
        {text}
      </text>
    </g>
  );
}

/** Incidents over time, as bars per hour or as a weekday × hour heatmap. Drawn with SVG attributes: the CSP refuses inline styles. */
export function IncidentsChart({ hourly, hourLabels, hourlyTitles, heat, labels }: Props) {
  const [view, setView] = useState<'hourly' | 'heatmap'>('hourly');
  const [range, setRange] = useState<'7' | '30'>('7');
  const [hover, setHover] = useState<Hover>(null);
  const current = heat[range === '7' ? 7 : 30];
  const peak = Math.max(...hourly);
  const leave = (event: PointerEvent) => {
    // A finger lifts as soon as it taps, so only the mouse clears on leaving.
    if (event.pointerType === 'mouse') setHover(null);
  };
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
            <Segmented label={labels.range} value={range} options={[['7', labels.range7], ['30', labels.range30]] as const} onChange={(next) => { setRange(next); setHover(null); }} />
          ) : null}
          <Segmented label={labels.view} value={view} options={[['hourly', labels.hourly], ['heatmap', labels.heatmap]] as const} onChange={(next) => { setView(next); setHover(null); }} />
        </div>
      </div>

      {view === 'hourly' ? (
        <svg viewBox="0 0 720 210" role="group" aria-label={`${labels.title}: ${labels.hourlySub}`} className="mt-4 block h-auto w-full touch-manipulation" onPointerLeave={leave}>
          {hourly.map((count, i) => {
            const height = peak === 0 ? 4 : Math.max(4, (count / peak) * 132);
            const isPeak = peak > 0 && count === peak;
            const active = hover?.kind === 'hourly' && hover.hour === i;
            return (
              <g key={i}>
                <rect x={i * 30} y={170 - height} width="24" height={height} rx="4" className="fill-brand-bar" fillOpacity={active || isPeak ? 1 : 0.38} role="img" aria-label={hourlyTitles[i]} />
                {/* The whole column answers the pointer, so a bar of one pixel is as easy to reach as the tallest. */}
                <rect x={i * 30 - 3} y="0" width="30" height="180" fill="transparent" onPointerEnter={() => setHover({ kind: 'hourly', hour: i })} onClick={() => setHover({ kind: 'hourly', hour: i })} />
              </g>
            );
          })}
          {[0, 6, 12, 18, 23].map((i) => (
            // The end labels hang inwards: centred on their bar they would be cut by the edge of the drawing.
            <text key={i} x={i === 0 ? 0 : i === 23 ? i * 30 + 24 : i * 30 + 12} y="198" textAnchor={i === 0 ? 'start' : i === 23 ? 'end' : 'middle'} fontSize="12" className="fill-muted font-mono">
              {`${hourLabels[i]}:00`}
            </text>
          ))}
          {hover?.kind === 'hourly' ? (
            <Tooltip text={hourlyTitles[hover.hour] ?? ''} centerX={hover.hour * 30 + 12} top={170 - (peak === 0 ? 4 : Math.max(4, ((hourly[hover.hour] ?? 0) / peak) * 132))} bottom={170} viewWidth={720} />
          ) : null}
        </svg>
      ) : current.total === 0 ? (
        <p className="py-16 text-center text-sm text-muted">{labels.empty}</p>
      ) : (
        <div className="mt-4">
          <svg viewBox="0 0 720 232" role="group" aria-label={`${labels.title}: ${labels.heatSub}`} className="block h-auto w-full touch-manipulation" onPointerLeave={leave}>
            {current.grid.map((row, day) => (
              <g key={day}>
                <text x="0" y={day * 28 + 17} fontSize="12" className="fill-muted">
                  {labels.days[day]}
                </text>
                {row.map((count, hour) => {
                  const level = count === 0 || current.max === 0 ? 0 : Math.ceil((count / current.max) * 4);
                  const active = hover?.kind === 'heat' && hover.day === day && hover.hour === hour;
                  return (
                    <g key={hour}>
                      <rect x={44 + hour * 28} y={day * 28} width="24" height="24" rx="5" className={`${level === 0 ? 'fill-raised' : 'fill-brand-bar'} ${active ? 'stroke-ink' : 'stroke-transparent'}`} strokeWidth="1.5" role="img" aria-label={current.titles[day]?.[hour]} {...(level > 0 && { fillOpacity: LEVEL_OPACITY[level - 1] })} />
                      <rect x={42 + hour * 28} y={day * 28 - 2} width="28" height="28" fill="transparent" onPointerEnter={() => setHover({ kind: 'heat', day, hour })} onClick={() => setHover({ kind: 'heat', day, hour })} />
                    </g>
                  );
                })}
              </g>
            ))}
            {hover?.kind === 'heat' ? (
              <Tooltip text={current.titles[hover.day]?.[hover.hour] ?? ''} centerX={44 + hover.hour * 28 + 12} top={hover.day * 28} bottom={hover.day * 28 + 24} viewWidth={720} />
            ) : null}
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
