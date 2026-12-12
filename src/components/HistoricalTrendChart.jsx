import React, { useMemo } from 'react';
import { Line } from 'react-chartjs-2';
import '../lib/chartSetup.js';
import { useReducedMotionPreference } from '../hooks/useSystemMotion.js';
import ChartReadings from './ChartReadings.jsx';

function finiteValues(values = []) {
  return values.filter(Number.isFinite);
}

function formatValue(value, unit) {
  if (!Number.isFinite(value)) return '—';
  const number = Number(value);
  const decimals = Number.isInteger(number) ? 0 : 1;
  return `${number.toFixed(decimals)}${unit}`;
}

function rgba(hex, alpha) {
  const clean = String(hex || '#F97316').replace('#', '');
  const normalized = clean.length === 3 ? clean.split('').map((part) => part + part).join('') : clean;
  const value = Number.parseInt(normalized, 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function weatherHourLabel(label) {
  const match = String(label ?? '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return String(label ?? '');
  const hour = Number(match[1]);
  const displayHour = hour % 12 || 12;
  return `${displayHour} ${hour < 12 ? 'AM' : 'PM'}`;
}

function hourKey(label) {
  const match = String(label ?? '').match(/^(\d{1,2}):(\d{2})$/);
  return match ? match[1] : String(label ?? '');
}

function trendDetails(values, unit) {
  const valid = finiteValues(values);
  if (!valid.length) {
    return { latest: '—', high: '—', low: '—', change: '—', direction: 'Waiting for data' };
  }
  const delta = valid[valid.length - 1] - valid[0];
  const direction = delta > 0.3 ? 'Rising' : delta < -0.3 ? 'Falling' : 'Steady';
  const sign = delta > 0 ? '+' : '';
  return {
    latest: formatValue(valid[valid.length - 1], unit),
    high: formatValue(Math.max(...valid), unit),
    low: formatValue(Math.min(...valid), unit),
    change: `${sign}${formatValue(delta, unit)}`,
    direction,
  };
}

const weatherBandsPlugin = {
  id: 'weatherBands',
  beforeDatasetsDraw(chart, _args, options) {
    if (!options?.enabled || !chart.chartArea) return;
    const { ctx, chartArea, scales } = chart;
    const y = scales.y;
    const clamp = (pixel) => Math.max(chartArea.top, Math.min(chartArea.bottom, pixel));
    const dangerY = clamp(y.getPixelForValue(options.dangerThreshold));
    const extremeY = clamp(y.getPixelForValue(options.extremeThreshold));

    ctx.save();
    if (dangerY > extremeY) {
      ctx.fillStyle = 'rgba(249, 115, 22, 0.07)';
      ctx.fillRect(chartArea.left, extremeY, chartArea.right - chartArea.left, dangerY - extremeY);
    }
    if (extremeY < chartArea.bottom) {
      ctx.fillStyle = 'rgba(220, 38, 38, 0.10)';
      ctx.fillRect(chartArea.left, chartArea.top, chartArea.right - chartArea.left, extremeY - chartArea.top);
    }
    ctx.restore();
  },
};

const latestLinePlugin = {
  id: 'weatherLatestLine',
  afterDraw(chart) {
    const dataset = chart.data.datasets[0];
    const meta = chart.getDatasetMeta(0);
    if (!dataset?.data?.length || !meta?.data?.length || !chart.chartArea) return;
    const point = meta.data[meta.data.length - 1];
    const { ctx, chartArea } = chart;

    ctx.save();
    const labelColor = chart.options.scales?.x?.ticks?.color || '#F8FAFC';
    ctx.strokeStyle = labelColor;
    ctx.globalAlpha = 0.5;
    ctx.setLineDash([4, 5]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(point.x, chartArea.top + 18);
    ctx.lineTo(point.x, chartArea.bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = labelColor;
    ctx.font = '700 9px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('LATEST', point.x, chartArea.top + 9);
    ctx.restore();
  },
};

export default function HistoricalTrendChart({
  metric,
  onMetricChange,
  labels = [],
  series = [],
  unit = '',
  dangerThreshold = 42,
  extremeThreshold = 52,
  periodLabel = 'Observed conditions',
  pointLabel = 'Points',
  lightSurface = false,
}) {
  const reduced = useReducedMotionPreference();
  const tabs = [
    { id: 'temperature', label: 'Temperature' },
    { id: 'humidity', label: 'Humidity' },
    { id: 'heatIndex', label: 'Heat index' },
  ];
  const primary = series[0];
  const values = useMemo(() => finiteValues(primary?.data), [primary]);
  const details = useMemo(() => trendDetails(primary?.data, unit), [primary, unit]);
  const hasData = labels.length >= 2 && values.length >= 2;
  const isHeatIndex = metric === 'heatIndex';
  const color = primary?.color || '#F97316';

  const yBounds = useMemo(() => {
    if (!values.length) return {};
    const low = Math.min(...values);
    const high = Math.max(...values);
    const padding = Math.max(metric === 'humidity' ? 3 : 1.5, (high - low) * 0.25);
    return {
      suggestedMin: metric === 'humidity' ? Math.max(0, Math.floor(low - padding)) : Math.floor(low - padding),
      suggestedMax: metric === 'humidity' ? Math.min(100, Math.ceil(high + padding)) : Math.ceil(high + padding),
    };
  }, [values, metric]);

  const chartData = useMemo(() => ({
    labels,
    datasets: [{
      label: primary?.label || 'Trend',
      data: primary?.data || [],
      borderColor: color,
      borderWidth: 3,
      borderCapStyle: 'round',
      borderJoinStyle: 'round',
      cubicInterpolationMode: 'monotone',
      tension: 0.38,
      fill: true,
      spanGaps: false,
      pointRadius: (context) => context.dataIndex === labels.length - 1 ? 5 : 0,
      pointHoverRadius: 6,
      pointHitRadius: 18,
      pointBackgroundColor: '#F8FAFC',
      pointBorderColor: color,
      pointBorderWidth: 3,
      backgroundColor: (context) => {
        const { chartArea, ctx } = context.chart;
        if (!chartArea) return rgba(color, 0.2);
        const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
        gradient.addColorStop(0, rgba(color, 0.38));
        gradient.addColorStop(0.7, rgba(color, 0.08));
        gradient.addColorStop(1, rgba(color, 0));
        return gradient;
      },
    }],
  }), [labels, primary, color]);

  const options = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    normalized: true,
    animation: reduced ? false : { duration: 400, easing: 'easeOutQuart' },
    interaction: { mode: 'index', intersect: false },
    layout: { padding: { top: 28, right: 18, left: 4 } },
    plugins: {
      legend: { display: false },
      weatherBands: { enabled: isHeatIndex, dangerThreshold, extremeThreshold },
      tooltip: {
        enabled: true,
        backgroundColor: '#0F172A',
        titleColor: '#CBD5E1',
        bodyColor: '#FFFFFF',
        borderColor: rgba(color, 0.55),
        borderWidth: 1,
        padding: 12,
        cornerRadius: 10,
        displayColors: false,
        callbacks: {
          title: (items) => items[0]?.label || '',
          label: (context) => `${primary?.label || 'Value'}: ${formatValue(context.parsed.y, unit)}`,
        },
      },
    },
    scales: {
      x: {
        offset: true,
        grid: { display: false },
        border: { display: false },
        ticks: {
          color: lightSurface ? '#496977' : '#AAB6CC',
          font: { family: 'Inter', size: 11, weight: '500' },
          maxRotation: 0,
          autoSkip: false,
          padding: 10,
          callback(value, index) {
            const label = this.getLabelForValue(value);
            const previous = index > 0 ? labels[index - 1] : null;
            if (previous !== null && hourKey(previous) === hourKey(label)) return '';
            return weatherHourLabel(label);
          },
        },
      },
      y: {
        ...yBounds,
        grace: '8%',
        grid: { color: lightSurface ? 'rgba(71, 126, 140, 0.18)' : 'rgba(148, 163, 184, 0.13)', drawTicks: false },
        border: { display: false },
        ticks: {
          color: lightSurface ? '#557484' : '#8FA0BA',
          font: { family: 'JetBrains Mono', size: 10 },
          padding: 8,
          maxTicksLimit: 6,
          callback: (value) => formatValue(value, unit),
        },
      },
    },
  }), [color, dangerThreshold, extremeThreshold, isHeatIndex, lightSurface, primary, unit, yBounds, labels, reduced]);

  const riskText = isHeatIndex && values.length
    ? Number(values[values.length - 1]) >= extremeThreshold
      ? 'Extreme threshold exceeded'
      : Number(values[values.length - 1]) >= dangerThreshold
      ? 'Danger threshold exceeded'
      : 'Below configured danger threshold'
    : `${details.direction} across ${values.length} samples`;

  return (
    <div className={`weather-trend-card${hasData ? '' : ' is-empty'}`}>
      <div className="card-header">
        <div>
          <div className="weather-kicker">Observed conditions · {periodLabel}</div>
          <h2>{primary?.label || 'Network trend'}</h2>
        </div>
        <div className="now-val">Latest recorded <strong>{details.latest}</strong></div>
      </div>

      <div className="hist-tabs" role="tablist" aria-label="Trend metric">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={metric === tab.id}
            className={`hist-tab${metric === tab.id ? ' active' : ''}`}
            onClick={() => onMetricChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="chart-wrap">
        {hasData ? (
          <Line
            data={chartData}
            options={options}
            plugins={[weatherBandsPlugin, latestLinePlugin]}
            role="img" aria-label={`${primary?.label || 'Network trend'}, ${labels.length} points. Times are in PHT. Exact values available using View network trend readings.`}
          />
        ) : (
          <div className="hist-empty">
            At least two telemetry readings are needed to draw this trend.
          </div>
        )}
      </div>

      <ChartReadings title="Network trend" labels={labels} series={series.map(item => ({ ...item, unit }))} />
      <div className="details-grid">
        <div className="detail-box"><div className="label">High</div><div className="value">{details.high}</div></div>
        <div className="detail-box"><div className="label">Low</div><div className="value">{details.low}</div></div>
        <div className="detail-box"><div className="label">Change</div><div className="value">{details.change}</div></div>
        <div className="detail-box"><div className="label">{pointLabel}</div><div className="value">{values.length}</div></div>
      </div>

      <div className={`weather-status ${isHeatIndex && values.at(-1) >= dangerThreshold ? 'warning' : ''}`}>
        <span className="status-dot" style={{ background: values.length ? color : 'var(--text-faint)' }} />
        <span>{values.length ? riskText : 'No readings recorded yet'}</span>
        {labels.length > 0 && <span className="status-window">{labels[0]}–{labels[labels.length - 1]}</span>}
      </div>
    </div>
  );
}
