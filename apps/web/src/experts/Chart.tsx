import { useEffect, useRef, useState, type JSX } from 'react';
import { figureText, labelStep, niceScale } from './reports';
import { formatMinorAmount } from './money';

interface Point {
  key: string;
  label: string;
  value: number;
}

const HEIGHT = 240;
const TOP = 20;
const BOTTOM = 30;

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    setWidth(Math.max(240, Math.floor(node.getBoundingClientRect().width)));
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(240, Math.floor(entry.contentRect.width)));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/**
 * A bar or line chart in plain SVG, drawn at the width it has. Every point is
 * reachable with the keyboard and has a text name; the table view next to it
 * shows the same numbers.
 */
export function Chart(props: {
  kind: 'bar' | 'line';
  points: Point[];
  currency: string | null;
  title: string;
}): JSX.Element {
  const { kind, points, currency, title } = props;
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);

  const scale = niceScale(Math.max(0, ...points.map((p) => p.value)));
  const axis = (v: number): string =>
    currency ? formatMinorAmount(v, currency) : figureText(v, null);
  const left = 12 + Math.max(...scale.ticks.map((t) => axis(t).length)) * 7;
  const right = 12;
  const plotW = Math.max(40, width - left - right);
  const plotH = HEIGHT - TOP - BOTTOM;
  const band = plotW / Math.max(1, points.length);
  const x = (i: number): number => left + band * (i + 0.5);
  const y = (v: number): number => TOP + plotH - (v / scale.max) * plotH;
  const step = labelStep(points.length, plotW);
  const barW = Math.min(56, band * 0.64);
  const showValues = points.length <= 12 && band >= 28;
  const value = (p: Point): string => figureText(p.value, currency);
  const tip = active !== null ? points[active] : undefined;

  return (
    <div className="xp-chart" ref={ref}>
      <svg
        width={width}
        height={HEIGHT}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        role="group"
        aria-label={title}
      >
        {scale.ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={left} x2={left + plotW} y1={y(t)} y2={y(t)} />
            <text x={left - 8} y={y(t) + 4} textAnchor="end">
              {axis(t)}
            </text>
          </g>
        ))}
        {kind === 'line' && points.length > 1 ? (
          <polyline
            className="line"
            fill="none"
            points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')}
          />
        ) : null}
        {points.map((p, i) => (
          <g
            key={p.key}
            tabIndex={0}
            role="img"
            aria-label={`${p.label}: ${value(p)}`}
            onMouseEnter={() => setActive(i)}
            onMouseLeave={() => setActive((a) => (a === i ? null : a))}
            onFocus={() => setActive(i)}
            onBlur={() => setActive((a) => (a === i ? null : a))}
          >
            <rect className="hit" x={left + band * i} y={TOP} width={band} height={plotH} />
            {kind === 'bar' ? (
              <rect
                className="bar"
                x={x(i) - barW / 2}
                y={y(p.value)}
                width={barW}
                height={Math.max(p.value > 0 ? 2 : 0, TOP + plotH - y(p.value))}
                rx={2}
              />
            ) : (
              <circle className="dot" cx={x(i)} cy={y(p.value)} r={active === i ? 6 : 4} />
            )}
            {showValues && p.value > 0 ? (
              <text className="val" x={x(i)} y={y(p.value) - 8} textAnchor="middle">
                {value(p)}
              </text>
            ) : null}
          </g>
        ))}
        {points.map((p, i) =>
          i % step === 0 ? (
            <text key={`l-${p.key}`} x={x(i)} y={HEIGHT - 8} textAnchor="middle">
              {p.label}
            </text>
          ) : null,
        )}
      </svg>
      {tip && active !== null ? (
        <div
          className="xp-tip"
          aria-hidden="true"
          style={{ left: Math.min(Math.max(x(active), 60), width - 60), top: y(tip.value) }}
        >
          {tip.label}: <strong>{value(tip)}</strong>
        </div>
      ) : null}
    </div>
  );
}
