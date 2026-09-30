import React, { useMemo, useState } from 'react';
import StatCard from '../components/statcard.jsx';
import HistoricalTrendChart from '../components/HistoricalTrendChart.jsx';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { aggregateHistoryByRange } from '../lib/helpers.js';

const RANGES = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' }
];

export default function Analytics() {
  const { history, settings } = useHeatsafe();
  const [range, setRange] = useState('daily');
  const [metric, setMetric] = useState('heatIndex');

  // Built from real recorded telemetry history — not random demo data.
  // Ranges longer than the data actually collected so far will show fewer
  // points (or an honest "not enough data yet" state) rather than padding
  // with fabricated numbers.
  const analytics = useMemo(
    () => aggregateHistoryByRange(history, range, settings?.dangerThreshold ?? 42, metric),
    [history, range, settings?.dangerThreshold, metric]
  );
  const heatSummary = useMemo(
    () => aggregateHistoryByRange(history, range, settings?.dangerThreshold ?? 42, 'heatIndex'),
    [history, range, settings?.dangerThreshold]
  );

  // Per-metric series + unit for the weather.com-style chart. Each tabs
  // maps to the matching history key.
  const seriesConfig = {
    heatIndex: [{ key: 'heatIndex', label: 'Heat index', data: analytics.data, color: '#DC2626' }],
    temperature: [{ key: 'temperature', label: 'Temperature', data: analytics.data, color: '#F97316' }],
    humidity: [{ key: 'humidity', label: 'Humidity (%)', data: analytics.data, color: '#0EA5E9' }]
  };
  const unitConfig = { heatIndex: '°C', temperature: '°C', humidity: '%' };
  const metricLabel = { heatIndex: 'heat index', temperature: 'temperature', humidity: 'humidity' };
  const isHourly = analytics.granularity === 'hourly';
  const isMinuteFallback = analytics.granularity === 'minute';

  return (
    <div className="page active">
      <div className="page-head">
        <div><h1>Historical analytics</h1><p>Real telemetry history — daily/weekly/monthly averages computed from actual sensor readings</p></div>
      </div>
      <div className="toolbar">
        {RANGES.map(r => (
          <button
            key={r.id}
            className={`tb-btn${range === r.id ? '' : ' ghost'}`}
            aria-pressed={range === r.id}
            onClick={() => setRange(r.id)}
          >
            {r.label}
          </button>
        ))}
      </div>
      <div className="grid grid-3" style={{ marginBottom: 14 }}>
        <StatCard icon="thermo" label="Avg heat index" value={heatSummary.avg} unit={heatSummary.avg === '—' ? '' : '°C'} sub="Selected range" color="#F97316" />
        <StatCard icon="trendup" label="Peak heat index" value={heatSummary.peak} unit={heatSummary.peak === '—' ? '' : '°C'} sub={heatSummary.peak === '—' ? 'No data yet' : `Peak at ${heatSummary.peakLabel}`} color="#DC2626" />
        <StatCard icon="alert" label="Threshold breaches" value={heatSummary.data.length ? heatSummary.breaches : '—'} unit="" sub={heatSummary.data.length ? `≥ ${settings?.dangerThreshold ?? 42}°C` : 'Awaiting readings'} color="#FACC15" />
      </div>
      <div className="card chart-card" style={{ padding: 0 }}>
        <HistoricalTrendChart
          metric={metric}
          onMetricChange={setMetric}
          labels={analytics.labels}
          series={seriesConfig[metric]}
          unit={unitConfig[metric]}
          dangerThreshold={settings?.dangerThreshold ?? 42}
          extremeThreshold={settings?.extremeThreshold ?? 52}
          periodLabel={!analytics.data.length ? 'Awaiting readings' : isHourly ? 'Hourly averages' : isMinuteFallback ? 'Recorded readings' : 'Daily averages'}
          pointLabel={isHourly ? 'Hours' : isMinuteFallback ? 'Readings' : 'Days'}
        />
      </div>
    </div>
  );
}
