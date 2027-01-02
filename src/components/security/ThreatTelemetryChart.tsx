import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Activity, Filter, RotateCcw } from 'lucide-react';
import { buildChartTokens } from '../../lib/chartTokens';
import type { ThemeId } from '../../types/os';
import { OsSectionCard } from '../ui/SystemPrimitives';
import {
  THREAT_SOURCE_META,
  aggregateThreatTelemetry,
  type ThreatSourceCategory,
  type ThreatTelemetryBucket,
  type ThreatTelemetryEvent,
} from '../../services/antivirusService';

type TimeRange = '24h' | '7d' | '30d';

interface ThreatTelemetryChartProps {
  events: ThreatTelemetryEvent[];
  onSimulateSample?: () => void;
}

const ALL_SOURCE_IDS: ThreatSourceCategory[] = THREAT_SOURCE_META.map((s) => s.id);
const VALID_THEMES = new Set<ThemeId>([
  'liquid',
  'atelier',
  'parchment',
  'aurora',
  'graphite',
  'midnight',
  'ocean',
  'sunset',
  'paper',
]);

function readActiveTheme(): ThemeId {
  if (typeof document === 'undefined') return 'liquid';
  const raw = document.documentElement.getAttribute('data-theme') as ThemeId | null;
  return raw && VALID_THEMES.has(raw) ? raw : 'liquid';
}

function readHighContrast(): boolean {
  if (typeof document === 'undefined') return false;
  return (
    document.documentElement.classList.contains('nos-high-contrast') ||
    document.documentElement.getAttribute('data-high-contrast') === 'true'
  );
}

export const ThreatTelemetryChart: React.FC<ThreatTelemetryChartProps> = ({
  events,
  onSimulateSample,
}) => {
  const [range, setRange] = useState<TimeRange>('7d');
  const [activeSources, setActiveSources] = useState<ThreatSourceCategory[]>(ALL_SOURCE_IDS);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(640);
  const [themeState, setThemeState] = useState<{ theme: ThemeId; highContrast: boolean }>(() => ({
    theme: readActiveTheme(),
    highContrast: readHighContrast(),
  }));

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
    const sync = () => {
      const nextTheme = readActiveTheme();
      const nextHC = readHighContrast();
      setThemeState((prev) =>
        prev.theme === nextTheme && prev.highContrast === nextHC
          ? prev
          : { theme: nextTheme, highContrast: nextHC }
      );
    };
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-high-contrast', 'class'],
    });
    return () => obs.disconnect();
  }, []);

  const chartTokens = useMemo(
    () =>
      buildChartTokens({
        theme: themeState.theme,
        highContrast: themeState.highContrast,
      }),
    [themeState.theme, themeState.highContrast]
  );

  const sourceColorMap = useMemo(() => {
    const map = new Map<ThreatSourceCategory, string>();
    THREAT_SOURCE_META.forEach((meta, idx) => {
      map.set(meta.id, chartTokens.series[idx % chartTokens.series.length]);
    });
    return map;
  }, [chartTokens]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.max(280, Math.round(el.clientWidth));
      setContainerWidth(next);
    };
    updateWidth();

    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(() => updateWidth());
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const buckets = useMemo(
    () => aggregateThreatTelemetry(events, range, activeSources),
    [events, range, activeSources]
  );

  const sourceTotals = useMemo(() => {
    const map: Record<ThreatSourceCategory, number> = {
      'web-shield': 0,
      'file-shield': 0,
      'vfs-scanner': 0,
      'app-audit': 0,
      'privacy-sensors': 0,
    };
    const spanMs =
      range === '24h' ? 24 * 3_600_000 : range === '7d' ? 7 * 86_400_000 : 30 * 86_400_000;
    const cutoff = Date.now() - spanMs;
    for (const ev of events) {
      if (ev.ts >= cutoff) {
        map[ev.source] += Math.max(1, ev.count || 1);
      }
    }
    return map;
  }, [events, range]);

  const summary = useMemo(() => {
    let total = 0;
    let severe = 0;
    let peakBucket: ThreatTelemetryBucket | null = null;
    for (const b of buckets) {
      total += b.total;
      severe += b.severeCount;
      if (!peakBucket || b.total > peakBucket.total) {
        peakBucket = b;
      }
    }
    let topSource: ThreatSourceCategory | null = null;
    let topCount = 0;
    for (const src of activeSources) {
      if (sourceTotals[src] > topCount) {
        topCount = sourceTotals[src];
        topSource = src;
      }
    }
    const topSourceMeta = THREAT_SOURCE_META.find((m) => m.id === topSource);
    return {
      total,
      severe,
      peakLabel: peakBucket && peakBucket.total > 0 ? `${peakBucket.label} (${peakBucket.total})` : 'None',
      topSourceLabel: topSourceMeta ? `${topSourceMeta.label} (${topCount})` : 'None',
    };
  }, [buckets, activeSources, sourceTotals]);

  const svgHeight = 236;
  const margin = useMemo(() => ({ top: 18, right: 16, bottom: 30, left: 34 }), []);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = containerWidth;
    const innerW = Math.max(120, width - margin.left - margin.right);
    const innerH = Math.max(90, svgHeight - margin.top - margin.bottom);

    svg.attr('viewBox', `0 0 ${width} ${svgHeight}`).attr('width', width).attr('height', svgHeight);

    const defs = svg.append('defs');
    const areaGrad = defs
      .append('linearGradient')
      .attr('id', 'nosThreatFreqGrad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    areaGrad
      .append('stop')
      .attr('offset', '0%')
      .attr('stop-color', chartTokens.series[0])
      .attr('stop-opacity', chartTokens.areaTopOpacity);
    areaGrad
      .append('stop')
      .attr('offset', '100%')
      .attr('stop-color', chartTokens.series[0])
      .attr('stop-opacity', chartTokens.areaBottomOpacity);

    const root = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const maxTotal = d3.max(buckets, (d) => d.total) ?? 0;
    const yMax = Math.max(4, Math.ceil(maxTotal * 1.2));

    const xBand = d3
      .scaleBand<string>()
      .domain(buckets.map((b) => b.key))
      .range([0, innerW])
      .padding(0.28);

    const yScale = d3.scaleLinear().domain([0, yMax]).nice(4).range([innerH, 0]);

    // Horizontal gridlines driven by unified chart tokens
    const yTicks = yScale.ticks(4);
    root
      .append('g')
      .selectAll('line')
      .data(yTicks)
      .join('line')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', (d) => yScale(d))
      .attr('y2', (d) => yScale(d))
      .attr('stroke', chartTokens.gridStroke)
      .attr('stroke-dasharray', chartTokens.gridDasharray);

    // Y axis
    const yAxis = d3
      .axisLeft(yScale)
      .ticks(4)
      .tickSize(0)
      .tickPadding(8)
      .tickFormat((v) => String(Math.round(Number(v))));

    const yAxisG = root.append('g').call(yAxis);
    yAxisG.select('.domain').remove();
    yAxisG
      .selectAll('text')
      .attr('fill', chartTokens.axisTextColor)
      .style('font-size', `${chartTokens.axisFontSizePx}px`)
      .style('font-family', chartTokens.axisFontFamily);

    // X axis
    const stepSkip = width < 440 ? 3 : buckets.length > 10 ? 2 : 1;
    const xAxis = d3
      .axisBottom(xBand)
      .tickSize(0)
      .tickPadding(10)
      .tickFormat((key, i) => {
        if (i % stepSkip !== 0 && i !== buckets.length - 1) return '';
        return buckets[i]?.label || key;
      });

    const xAxisG = root.append('g').attr('transform', `translate(0,${innerH})`).call(xAxis);
    xAxisG.select('.domain').attr('stroke', chartTokens.gridStroke);
    xAxisG
      .selectAll('text')
      .attr('fill', chartTokens.axisTextColor)
      .style('font-size', `${chartTokens.axisFontSizePx}px`)
      .style('font-family', chartTokens.axisFontFamily);

    // Stacked bars for malware source distribution
    const keysToStack = activeSources.length > 0 ? activeSources : ALL_SOURCE_IDS;
    const stackGen = d3.stack<ThreatTelemetryBucket, ThreatSourceCategory>().keys(keysToStack);
    const stackedSeries = stackGen(buckets);

    const barsGroup = root.append('g').attr('class', 'threat-stacked-bars');
    barsGroup
      .selectAll('g.layer')
      .data(stackedSeries)
      .join('g')
      .attr('class', 'layer')
      .attr('fill', (layer) => sourceColorMap.get(layer.key) || chartTokens.series[0])
      .selectAll('rect')
      .data((layer) => layer.map((seg) => ({ seg, key: layer.key })))
      .join('rect')
      .attr('x', (d) => xBand(d.seg.data.key) ?? 0)
      .attr('width', xBand.bandwidth())
      .attr('y', (d) => yScale(d.seg[1]))
      .attr('height', (d) => Math.max(0, yScale(d.seg[0]) - yScale(d.seg[1])))
      .attr('rx', 2.5)
      .attr('opacity', (_d, idx) => (hoveredIdx === null || hoveredIdx === idx ? 0.86 : 0.45));

    // Area + smoothed curve for total detection frequency
    const getCenterX = (b: ThreatTelemetryBucket) => (xBand(b.key) ?? 0) + xBand.bandwidth() / 2;

    const areaGen = d3
      .area<ThreatTelemetryBucket>()
      .x((b) => getCenterX(b))
      .y0(innerH)
      .y1((b) => yScale(b.total))
      .curve(d3.curveMonotoneX);

    root.append('path').datum(buckets).attr('fill', 'url(#nosThreatFreqGrad)').attr('d', areaGen).attr('pointer-events', 'none');

    const lineGen = d3
      .line<ThreatTelemetryBucket>()
      .x((b) => getCenterX(b))
      .y((b) => yScale(b.total))
      .curve(d3.curveMonotoneX);

    root
      .append('path')
      .datum(buckets)
      .attr('fill', 'none')
      .attr('stroke', chartTokens.series[0])
      .attr('stroke-width', 2)
      .attr('d', lineGen)
      .attr('pointer-events', 'none');

    // Crosshair for hovered bucket
    if (hoveredIdx !== null && buckets[hoveredIdx]) {
      const target = buckets[hoveredIdx];
      const cx = getCenterX(target);
      root
        .append('line')
        .attr('x1', cx)
        .attr('x2', cx)
        .attr('y1', 0)
        .attr('y2', innerH)
        .attr('stroke', chartTokens.series[0])
        .attr('stroke-width', 1)
        .attr('stroke-dasharray', chartTokens.gridDasharray)
        .attr('pointer-events', 'none');
    }

    // Frequency dots
    root
      .append('g')
      .selectAll('circle')
      .data(buckets)
      .join('circle')
      .attr('cx', (b) => getCenterX(b))
      .attr('cy', (b) => yScale(b.total))
      .attr('r', (_b, idx) => (hoveredIdx === idx ? 4.5 : 2.8))
      .attr('fill', (_b, idx) => (hoveredIdx === idx ? chartTokens.series[0] : 'var(--nos-bg)'))
      .attr('stroke', chartTokens.series[0])
      .attr('stroke-width', 1.75)
      .attr('pointer-events', 'none');

    // Invisible interactive hit columns for smooth pointer hover
    const colWidth = innerW / Math.max(1, buckets.length);
    root
      .append('g')
      .selectAll('rect.hit-col')
      .data(buckets)
      .join('rect')
      .attr('class', 'hit-col')
      .attr('x', (_b, idx) => idx * colWidth)
      .attr('y', 0)
      .attr('width', colWidth)
      .attr('height', innerH)
      .attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('mouseenter', (_ev, d) => {
        const idx = buckets.findIndex((b) => b.key === d.key);
        setHoveredIdx(idx >= 0 ? idx : null);
      })
      .on('mouseleave', () => setHoveredIdx(null));
  }, [buckets, activeSources, containerWidth, hoveredIdx, margin, chartTokens, sourceColorMap]);

  const toggleSource = (id: ThreatSourceCategory) => {
    setActiveSources((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return ALL_SOURCE_IDS;
        return prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const hoveredBucket = hoveredIdx !== null ? buckets[hoveredIdx] ?? null : null;
  const tooltipAlignRight = hoveredIdx !== null && hoveredIdx > buckets.length / 2;

  return (
    <OsSectionCard
      title="Threat Detection & Source Telemetry"
      subtitle="Interactive D3 timeline correlating detection frequency with malware and sensor source distribution."
      headerAction={
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            className="flex rounded-[10px] border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-0.5"
            role="group"
            aria-label="Telemetry timeframe"
          >
            {(
              [
                { id: '24h', label: '24H' },
                { id: '7d', label: '7D' },
                { id: '30d', label: '30D' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`rounded-[7px] px-2.5 py-1 text-[10.5px] font-semibold transition-colors ${
                  range === opt.id
                    ? 'bg-[var(--nos-primary)] text-[var(--nos-primary-fg)]'
                    : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {onSimulateSample && (
            <button
              type="button"
              onClick={onSimulateSample}
              className="nos-btn py-1 px-2.5 text-[10.5px]"
              title="Run URL and heuristic check to log a fresh telemetry point"
            >
              <Activity className="h-3 w-3" />
              Log Check
            </button>
          )}
        </div>
      }
    >
      {/* KPI Telemetry Strip */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3.5 py-2.5">
          <div className="text-[10.5px] text-[var(--nos-muted)]">Detections ({range.toUpperCase()})</div>
          <div className="font-mono-tabular mt-0.5 text-sm font-semibold text-[var(--nos-text)]">
            {summary.total} Events
          </div>
        </div>
        <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3.5 py-2.5">
          <div className="text-[10.5px] text-[var(--nos-muted)]">High / Critical</div>
          <div className="font-mono-tabular mt-0.5 text-sm font-semibold text-[var(--nos-text-danger)]">
            {summary.severe} Severe
          </div>
        </div>
        <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3.5 py-2.5">
          <div className="text-[10.5px] text-[var(--nos-muted)]">Primary Source</div>
          <div className="font-mono-tabular mt-0.5 truncate text-sm font-semibold text-[var(--nos-text)]">
            {summary.topSourceLabel}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3.5 py-2.5">
          <div className="text-[10.5px] text-[var(--nos-muted)]">Peak Window</div>
          <div className="font-mono-tabular mt-0.5 truncate text-sm font-semibold text-[var(--nos-text)]">
            {summary.peakLabel}
          </div>
        </div>
      </div>

      {/* Interactive D3 Chart Canvas */}
      <div
        ref={wrapperRef}
        className="relative w-full overflow-hidden rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] pt-2"
      >
        <svg
          ref={svgRef}
          className="block w-full select-none"
          role="img"
          aria-label="Threat detection frequency and malware source distribution over time"
        />

        {hoveredBucket && (
          <div
            className={`pointer-events-none absolute top-2.5 z-10 min-w-[176px] rounded-xl border px-3 py-2 text-[11px] shadow-md ${
              tooltipAlignRight ? 'left-3' : 'right-3'
            }`}
            style={{
              backgroundColor: chartTokens.tooltipBg,
              borderColor: chartTokens.tooltipBorder,
              color: chartTokens.tooltipText,
            }}
          >
            <div
              className="font-mono-tabular flex items-center justify-between gap-3 border-b pb-1 font-semibold"
              style={{ borderColor: chartTokens.tooltipMuted }}
            >
              <span>{hoveredBucket.label}</span>
              <span style={{ color: chartTokens.series[0] }}>{hoveredBucket.total} total</span>
            </div>
            <div className="mt-1.5 space-y-0.5">
              {THREAT_SOURCE_META.filter((m) => activeSources.includes(m.id)).map((meta) => {
                const count = hoveredBucket[meta.id];
                const swatch = sourceColorMap.get(meta.id) || chartTokens.series[0];
                return (
                  <div key={meta.id} className="font-mono-tabular flex items-center justify-between gap-3 text-[10.5px]">
                    <span className="flex items-center gap-1.5" style={{ color: chartTokens.tooltipMuted }}>
                      <span
                        className="h-2 w-2 shrink-0 rounded-xs"
                        style={{ backgroundColor: swatch }}
                        aria-hidden="true"
                      />
                      {meta.label}
                    </span>
                    <span className="font-semibold">{count}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Clickable Malware Source Distribution Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 pr-1 text-[10.5px] font-medium text-[var(--nos-muted)]">
            <Filter className="h-3 w-3" />
            Sources:
          </span>
          {THREAT_SOURCE_META.map((src) => {
            const active = activeSources.includes(src.id);
            const swatch = sourceColorMap.get(src.id) || chartTokens.series[0];
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => toggleSource(src.id)}
                className={`inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[10.5px] font-medium transition ${
                  active
                    ? 'border-[var(--nos-border-strong)] bg-[var(--nos-input-bg)] text-[var(--nos-text)]'
                    : 'border-transparent bg-transparent text-[var(--nos-muted)] opacity-55 hover:opacity-85'
                }`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-xs"
                  style={{ backgroundColor: swatch }}
                  aria-hidden="true"
                />
                <span>{src.label}</span>
                <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                  {sourceTotals[src.id]}
                </span>
              </button>
            );
          })}
        </div>

        {activeSources.length < ALL_SOURCE_IDS.length && (
          <button
            type="button"
            onClick={() => setActiveSources(ALL_SOURCE_IDS)}
            className="nos-btn py-1 px-2 text-[10.5px]"
          >
            <RotateCcw className="h-3 w-3" />
            All Sources
          </button>
        )}
      </div>
    </OsSectionCard>
  );
};

export default ThreatTelemetryChart;
