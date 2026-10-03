import React from 'react';
import { Line } from 'react-chartjs-2';
import '../lib/chartSetup.js';
import { getCssVar } from '../lib/helpers.js';
import { useReducedMotionPreference } from '../hooks/useSystemMotion.js';
import ChartReadings from './ChartReadings.jsx';

export default function DualLineChart({ labels, actual, predicted, timestamps = false }) {
  const reduced = useReducedMotionPreference();
  const tick = getCssVar('--chart-tick') || '#64748B';
  const grid = getCssVar('--chart-grid') || '#E2E8F0';
  const legendColor = getCssVar('--text-dim') || '#475569';

  const points = (values) => timestamps ? values.map((y, i) => ({ x: labels[i], y })) : values;
  const timeLabel = (time) => new Date(Number(time)).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit' });
  const chartData = {
    labels,
    datasets: [
      { label: 'Actual', data: points(actual), borderColor: '#F97316', pointRadius: 2, borderWidth: 2, tension: 0.3 },
      { label: 'Predicted', data: points(predicted), borderColor: '#A78BFA', borderDash: [5, 4], pointRadius: 2, borderWidth: 2, tension: 0 }
    ]
  };

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    animation: reduced ? false : { duration: 400, easing: 'easeOutQuart' },
    plugins: {
      tooltip: timestamps ? { callbacks: { title: (items) => items.length ? timeLabel(items[0].parsed.x) : '' } } : {},
      legend: { display: true, labels: { color: legendColor, boxWidth: 10, font: { size: 11 } } }
    },
    scales: {
      x: { type: timestamps ? 'linear' : 'category', grid: { display: false }, ticks: { color: tick, font: { size: 10 }, maxTicksLimit: 6, ...(timestamps ? { callback: timeLabel } : {}) } },
      y: { grid: { color: grid }, ticks: { color: tick, font: { size: 10 } } }
    }
  };

  return (
    <div>
      <div style={{ position: 'relative', height: 220, width: '100%' }}>
        <Line data={chartData} options={options} role="img" aria-label="Actual and predicted heat index in degrees Celsius. Exact values available in View forecast readings. Times are in PHT." />
      </div>
      <ChartReadings title="Forecast" labels={labels} formatTime={timestamps ? timeLabel : undefined}
        series={[{ label: 'Actual', data: actual, unit: '°C' }, { label: 'Predicted', data: predicted, unit: '°C' }]} />
    </div>
  );
}
