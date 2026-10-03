import React, { useMemo, useRef } from 'react';
import { Line } from 'react-chartjs-2';
import '../lib/chartSetup.js';
import { getCssVar } from '../lib/helpers.js';
import { useReducedMotionPreference } from '../hooks/useSystemMotion.js';
import ChartReadings from './ChartReadings.jsx';

// Converts a hex color like "#F97316" into an "r, g, b" string for use in
// rgba() calls (needed for gradient stops with varying alpha).
function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const bigint = parseInt(clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `${r}, ${g}, ${b}`;
}

export default function TrendLineChart({ labels, data, color = '#A78BFA', unit = '' }) {
  const reduced = useReducedMotionPreference();
  const chartRef = useRef(null);
  const rgb = useMemo(() => hexToRgb(color), [color]);

  const tick = getCssVar('--chart-tick') || '#64748B';
  const grid = getCssVar('--chart-grid') || '#E2E8F0';
  const cardBg = getCssVar('--card') || '#FFFFFF';
  const textColor = getCssVar('--text') || '#0F172A';
  const borderColor = getCssVar('--border') || '#E2E8F0';

  const chartData = {
    labels,
    datasets: [{
      data,
      borderColor: color,
      borderWidth: 2.25,
      fill: true,
      tension: 0.4,
      pointRadius: 0,
      pointHoverRadius: 5,
      pointHoverBackgroundColor: color,
      pointHoverBorderColor: cardBg,
      pointHoverBorderWidth: 2,
      pointHitRadius: 18,
      // Scriptable gradient: fades from a soft tint at the top of the plot
      // area down to fully transparent, instead of a flat translucent fill.
      backgroundColor: (ctx) => {
        const { chartArea, ctx: canvasCtx } = ctx.chart;
        if (!chartArea) return `rgba(${rgb}, 0.15)`;
        const gradient = canvasCtx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
        gradient.addColorStop(0, `rgba(${rgb}, 0.32)`);
        gradient.addColorStop(1, `rgba(${rgb}, 0)`);
        return gradient;
      }
    }]
  };

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    animation: reduced ? false : { duration: 400, easing: 'easeOutQuart' },
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        enabled: true,
        backgroundColor: cardBg,
        titleColor: textColor,
        bodyColor: textColor,
        borderColor: borderColor,
        borderWidth: 1,
        padding: 10,
        cornerRadius: 8,
        displayColors: false,
        titleFont: { family: 'JetBrains Mono', size: 11, weight: '600' },
        bodyFont: { family: 'JetBrains Mono', size: 12 },
        callbacks: {
          label: (ctx) => `${ctx.parsed.y}${unit ? ' ' + unit : ''}`
        }
      }
    },
    scales: {
      x: {
        grid: { display: false },
        border: { display: false },
        ticks: { color: tick, font: { size: 10.5, family: 'Inter' }, maxRotation: 0, autoSkipPadding: 12 }
      },
      y: {
        grid: { color: grid, drawTicks: false },
        border: { display: false },
        ticks: { color: tick, font: { size: 10.5, family: 'JetBrains Mono' }, padding: 8 }
      }
    }
  };

  return (
    <div>
      <div style={{ position: 'relative', height: 220, width: '100%' }}>
        <Line ref={chartRef} data={chartData} options={options} role="img" aria-label={`Recorded trend, ${labels.length} points. Exact values available in View trend readings.`} />
      </div>
      <ChartReadings title="Trend" labels={labels} series={[{ label: 'Recorded value', data, unit }]} />
    </div>
  );
}
