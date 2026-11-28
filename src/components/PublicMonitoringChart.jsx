import React, { useMemo } from 'react';
import { Line } from 'react-chartjs-2';
import '../lib/chartSetup.js';

const styles = { heatIndex: { label: 'Heat index', color: '#F4C542', unit: '°C' }, temperature: { label: 'Temperature', color: '#4D7FE7', unit: '°C' }, humidity: { label: 'Humidity', color: '#53cced', unit: '%' } };
const formatTick = value => {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(1).replace(/\.0$/, '') : String(value);
};

function PublicMonitoringChart({ rows, metrics, reduced, period, error }) {
  const dual = metrics.includes('humidity');
  const data = useMemo(() => ({ datasets: metrics.map(key => ({
    label: styles[key].label, data: rows.map(row => ({ x: Date.parse(row.observedAt), y: Number.isFinite(row[key]) ? row[key] : null })),
    borderColor: styles[key].color, backgroundColor: `${styles[key].color}0b`, fill: !dual, borderWidth: 2, tension: .3, pointRadius: rows.length < 3 ? 3 : 0, pointHoverRadius: 5, pointHitRadius: 20, spanGaps: false, yAxisID: key === 'humidity' ? 'humidity' : 'y',
  })) }), [rows, metrics, dual]);
  const ticks = { color: '#8b98ad', font: { family: 'Inter, sans-serif', size: 10 }, maxTicksLimit: 5, padding: 8 };
  const time = (value, full = false) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', ...(period === '7 Days' || full ? { month: 'short', day: 'numeric' } : {}), ...(period !== '7 Days' || full ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}) }).format(value);
  const options = {
    responsive: true, maintainAspectRatio: false, animation: reduced ? false : { duration: 650 },
    interaction: { mode: 'index', intersect: false },
    plugins: { legend: { display: false }, tooltip: { backgroundColor: '#17202f', titleColor: '#f9fafb', bodyColor: '#cbd5e1', borderColor: '#344053', borderWidth: 1, padding: 12, callbacks: { title: items => time(items[0].parsed.x, true) + ' PHT', label: item => `${item.dataset.label}: ${item.parsed.y?.toFixed(1) ?? '—'}${styles[metrics[item.datasetIndex]].unit}` } } },
    scales: {
      x: { type: 'linear', ...(rows.length > 1 ? { min: Date.parse(rows[0].observedAt), max: Date.parse(rows.at(-1).observedAt) } : {}), grid: { display: false }, border: { display: false }, ticks: { ...ticks, maxRotation: 0, callback: value => time(value) } },
      y: { grid: { color: '#ffffff08', tickLength: 0 }, border: { display: false }, ticks: { ...ticks, callback: value => `${formatTick(value)}°` }, grace: '15%' },
      ...(dual ? { humidity: { position: 'right', grid: { display: false }, border: { display: false }, ticks: { ...ticks, color: '#6bafbf', callback: value => `${formatTick(value)}%` }, grace: '15%' } } : {}),
    },
  };
  const hasData = rows.some(row => metrics.some(key => Number.isFinite(row[key])));
  return <div className="hs-chart-canvas"><Line data={data} options={options} role="img" aria-label={`${metrics.map(key => styles[key].label).join(' and ')} history for ${period}. ${rows.length} readings. Exact values available using View readings.`} />{(!hasData || error) && <div className="hs-chart-empty"><span>{error ? 'History is temporarily unavailable' : 'Your environment, over time'}</span><p>{error ? 'Reconnecting automatically.' : 'Recorded readings will appear here.'}</p></div>}</div>;
}
export default React.memo(PublicMonitoringChart);
