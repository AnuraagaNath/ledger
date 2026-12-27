import { useState, type ReactElement } from 'react';
import type { MonthlySummary, TrendPoint } from '@core/ledger';
import type { Paise } from '@core/types';
import {
  CATEGORY_HEX_COLORS,
  CategoryIconGlyph,
  IconChevronDown,
  IconDownload,
  getCategoryTint,
} from '@ui/components/Icons';

import {
  formatCompactDisplayINR,
  formatDisplayCount,
  formatDisplayINR,
  formatDisplayPct,
} from '@ui/utils/privacy';

interface InsightsViewProps {
  readonly summary: MonthlySummary;
  readonly trend: readonly TrendPoint[];
  readonly showPaise: boolean;
  readonly hideNumbers?: boolean;
  readonly onExportCsv: () => void;
}

function shortMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short' });
}

export function InsightsView({
  summary,
  trend,
  showPaise,
  hideNumbers = false,
  onExportCsv,
}: InsightsViewProps): ReactElement {
  const [expandedId, setExpandedId] = useState<string | null>(summary.groupsSorted[0]?.id ?? null);
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);

  const nonZeroTrend = trend.filter((p) => p.totalPaise > 0);
  const avgPaise =
    nonZeroTrend.length > 0
      ? (Math.round(
          nonZeroTrend.reduce((s, p) => s + p.totalPaise, 0) / nonZeroTrend.length,
        ) as Paise)
      : (0 as Paise);
  const peakPoint = trend.reduce<TrendPoint | null>(
    (best, pt) => (!best || pt.totalPaise > best.totalPaise ? pt : best),
    null,
  );
  const maxTrend = Math.max(1, ...trend.map((p) => p.totalPaise));
  const maxMethod = Math.max(1, ...summary.methodsSorted.map((m) => m.totalPaise));

  // Interactive SVG Donut segments
  const radius = 68;
  const strokeWidth = 24;
  const circumference = 2 * Math.PI * radius;
  let runningOffset = 0;
  const donutSegments = summary.groupsSorted.map((group, idx) => {
    const fraction =
      summary.grossExpensePaise > 0 ? group.totalPaise / summary.grossExpensePaise : 0;
    const dash = fraction * circumference;
    const offset = runningOffset;
    runningOffset += dash;
    return {
      group,
      color: CATEGORY_HEX_COLORS[idx % CATEGORY_HEX_COLORS.length] ?? '#0071E3',
      dash,
      offset,
      pct: Math.round(fraction * 100),
    };
  });

  const activeSegment = donutSegments.find((s) => s.group.id === hoveredGroupId);

  return (
    <div className="view-stage">
      {/* Summary KPI Row */}
      <section
        className="kpi-grid stagger-1"
        style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}
      >
        <div className="kpi-card">
          <span className="kpi-label">6-Month Average</span>
          <span className="kpi-val">{formatDisplayINR(avgPaise, showPaise, hideNumbers)}</span>
          <span className="kpi-sub">across active months</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Peak Month</span>
          <span className="kpi-val">
            {peakPoint && peakPoint.totalPaise > 0
              ? formatDisplayINR(peakPoint.totalPaise, showPaise, hideNumbers)
              : '—'}
          </span>
          <span className="kpi-sub">
            {peakPoint && peakPoint.totalPaise > 0 ? shortMonth(peakPoint.ym) : 'No data yet'}
          </span>
        </div>
        <div className="kpi-card" style={{ justifyContent: 'center' }}>
          <span className="kpi-label">Export Report</span>
          <button
            type="button"
            className="btn-soft btn-soft-accent"
            style={{ marginTop: 6, width: 'fit-content' }}
            onClick={onExportCsv}
          >
            <IconDownload size={14} />
            Download CSV
          </button>
        </div>
      </section>

      {/* Donut + 6-Month Trend */}
      <div className="grid-2 stagger-2">
        <section className="card">
          <div className="card-header">
            <h3 className="card-title">Category Share</h3>
            <span className="kpi-sub">
              {formatDisplayCount(summary.groupsSorted.length, hideNumbers)} groups
            </span>
          </div>
          {donutSegments.length === 0 ? (
            <div className="empty-state" style={{ padding: '28px 12px' }}>
              <p className="empty-desc">Add expenses this month to see your breakdown.</p>
            </div>
          ) : (
            <div className="donut-layout">
              <div className="donut-svg-wrap">
                <svg width="176" height="176" viewBox="0 0 176 176">
                  <circle
                    cx="88"
                    cy="88"
                    r={radius}
                    fill="none"
                    stroke="var(--bg-secondary)"
                    strokeWidth={strokeWidth}
                  />
                  {donutSegments.map((seg) => {
                    const isFocused = hoveredGroupId === seg.group.id;
                    return (
                      <circle
                        key={seg.group.id}
                        cx="88"
                        cy="88"
                        r={radius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={isFocused ? strokeWidth + 4 : strokeWidth}
                        strokeDasharray={`${Math.max(1, seg.dash - 2)} ${circumference}`}
                        strokeDashoffset={-seg.offset}
                        transform="rotate(-90 88 88)"
                        style={{
                          cursor: 'pointer',
                          opacity: hoveredGroupId && !isFocused ? 0.42 : 1,
                          transition: 'stroke-width 0.25s var(--spring), opacity 0.22s var(--ease)',
                        }}
                        onMouseEnter={() => setHoveredGroupId(seg.group.id)}
                        onMouseLeave={() => setHoveredGroupId(null)}
                      />
                    );
                  })}
                </svg>
                <div className="donut-center">
                  <span className="donut-center-label">
                    {activeSegment ? activeSegment.group.name : 'Total Spent'}
                  </span>
                  <span className="donut-center-val">
                    {formatCompactDisplayINR(
                      activeSegment ? activeSegment.group.totalPaise : summary.grossExpensePaise,
                      hideNumbers,
                    )}
                  </span>
                </div>
              </div>

              <div className="donut-legend">
                {donutSegments.slice(0, 6).map((seg) => (
                  <div
                    key={seg.group.id}
                    className={`legend-row ${hoveredGroupId === seg.group.id ? 'active' : ''}`}
                    onMouseEnter={() => setHoveredGroupId(seg.group.id)}
                    onMouseLeave={() => setHoveredGroupId(null)}
                    onClick={() =>
                      setExpandedId((prev) => (prev === seg.group.id ? null : seg.group.id))
                    }
                  >
                    <span className="bar-name">
                      <span className="bar-dot" style={{ background: seg.color }} />
                      <span>{seg.group.name}</span>
                    </span>
                    <span className="tnum" style={{ fontWeight: 600 }}>
                      {formatDisplayPct(seg.pct, hideNumbers)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <h3 className="card-title">6-Month Spending</h3>
          </div>
          <div className="trend-chart" style={{ height: 186 }}>
            {trend.map((pt, idx) => {
              const heightPct =
                pt.totalPaise > 0 ? Math.max(8, (pt.totalPaise / maxTrend) * 100) : 0;
              return (
                <div
                  key={pt.ym}
                  className={`trend-col ${idx === trend.length - 1 ? 'current' : ''}`}
                >
                  {pt.totalPaise > 0 && (
                    <span className="trend-val">
                      {formatCompactDisplayINR(pt.totalPaise, hideNumbers)}
                    </span>
                  )}
                  <div className="trend-bar-track">
                    <div
                      className="trend-bar-fill"
                      style={{ height: `${heightPct}%`, animationDelay: `${idx * 55}ms` }}
                    />
                  </div>
                  <span className="trend-lbl">{shortMonth(pt.ym)}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Payment Methods */}
      {summary.methodsSorted.length > 0 && (
        <section className="card stagger-3" style={{ marginBottom: 16 }}>
          <div className="card-header">
            <h3 className="card-title">Payment Methods</h3>
          </div>
          {summary.methodsSorted.map((method, idx) => {
            const pct =
              summary.grossExpensePaise > 0
                ? Math.round((method.totalPaise / summary.grossExpensePaise) * 100)
                : 0;
            const widthPct = Math.max(4, (method.totalPaise / maxMethod) * 100);
            const color = CATEGORY_HEX_COLORS[idx % CATEGORY_HEX_COLORS.length] ?? '#0071E3';
            return (
              <div key={method.name} className="bar-row">
                <div className="bar-top">
                  <span className="bar-name">{method.name}</span>
                  <span className="tnum" style={{ fontWeight: 600 }}>
                    {formatDisplayINR(method.totalPaise, showPaise, hideNumbers)}{' '}
                    <span style={{ color: 'var(--label-tertiary)', fontWeight: 500 }}>
                      {formatDisplayPct(pct, hideNumbers)}
                    </span>
                  </span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${widthPct}%`, background: color }} />
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Expandable Category Accordions */}
      {summary.groupsSorted.length > 0 && (
        <section className="stagger-4">
          <div className="eyebrow" style={{ margin: '0 0 10px 4px' }}>
            Category Details
          </div>
          {summary.groupsSorted.map((group) => {
            const expanded = expandedId === group.id;
            const subsSorted = Object.entries(group.subs).sort((a, b) => b[1] - a[1]);
            const pct =
              summary.grossExpensePaise > 0
                ? Math.round((group.totalPaise / summary.grossExpensePaise) * 100)
                : 0;
            return (
              <div key={group.id} className={`accordion-card ${expanded ? 'expanded' : ''}`}>
                <button
                  type="button"
                  className="accordion-hdr"
                  onClick={() => setExpandedId(expanded ? null : group.id)}
                  aria-expanded={expanded}
                >
                  <div className="row-left">
                    <div className={`cat-badge ${getCategoryTint(group.icon)}`}>
                      <CategoryIconGlyph icon={group.icon} />
                    </div>
                    <div className="row-meta">
                      <span className="row-title">{group.name}</span>
                      <span className="row-sub">
                        {formatDisplayCount(group.count, hideNumbers)}{' '}
                        {group.count === 1 ? 'entry' : 'entries'} ·{' '}
                        {formatDisplayPct(pct, hideNumbers)}
                      </span>
                    </div>
                  </div>
                  <div className="row-right">
                    <span className="row-amount">
                      {formatDisplayINR(group.totalPaise, showPaise, hideNumbers)}
                    </span>
                    <span className="accordion-chevron">
                      <IconChevronDown size={17} />
                    </span>
                  </div>
                </button>
                <div className="accordion-body-wrap">
                  <div className="accordion-body-inner">
                    <div className="accordion-body">
                      {subsSorted.map(([subName, amount]) => (
                        <div key={subName} className="sub-row">
                          <span>{subName}</span>
                          <span className="tnum" style={{ fontWeight: 600 }}>
                            {formatDisplayINR(amount, showPaise, hideNumbers)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
