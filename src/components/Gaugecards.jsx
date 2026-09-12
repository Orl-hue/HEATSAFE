import React from 'react';

export function HeatIndexGauge({ value, dangerThreshold, extremeThreshold, label, color, sub }) {
  const scaleMax = extremeThreshold + 8;
  const clamped = Math.max(0, Math.min(value, scaleMax));
  const frac = clamped / scaleMax;

  const cx = 80;
  const cy = 76;
  const r = 62;
  const startAngle = 180;
  const endAngle = 0;

  function pointOnArc(angleDeg) {
    const rad = (Math.PI / 180) * angleDeg;
    return { x: cx - r * Math.cos(rad), y: cy - r * Math.sin(rad) };
  }

  const needleAngle = startAngle - frac * 180;
  const needlePoint = pointOnArc(needleAngle);
  const start = pointOnArc(startAngle);

  return (
    <div className="card stat-card">
      <div className="card-title" style={{ marginBottom: 4 }}>{label}</div>
      <svg viewBox="0 0 160 92" style={{ width: '100%', height: 78 }}>
        <path d={`M${start.x},${start.y} A${r},${r} 0 0 1 ${pointOnArc(endAngle).x},${pointOnArc(endAngle).y}`}
          fill="none" stroke="var(--card-2)" strokeWidth="10" />
        <path d={`M${start.x},${start.y} A${r},${r} 0 0 1 ${needlePoint.x},${needlePoint.y}`}
          fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" />
        <circle cx={needlePoint.x} cy={needlePoint.y} r="6" fill="var(--text)" />
      </svg>
      <div className="stat-val" style={{ marginTop: -6 }}>{value}<span style={{ fontSize: 13, color: 'var(--text-faint)', fontWeight: 500 }}> °C</span></div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export function PredictionRing({ value, available, quality, sub, color }) {
  const circ = 2 * Math.PI * 32;
  const qualityFraction = { high: 1, medium: 0.66, low: 0.33 }[quality] || 0;
  const dash = circ * qualityFraction;
  const displayValue = available && Number.isFinite(Number(value)) ? `${Number(value).toFixed(1)}°` : '—';
  const qualityText = available ? quality || 'low' : 'unavailable';

  return (
    <div className="card stat-card" style={{ padding: 18 }}>
      <div className="card-title" style={{ marginBottom: 10 }}>Predicted heat index</div>
      <svg viewBox="0 0 90 90" style={{ width: 78, height: 78, display: 'block', margin: '0 auto' }}>
        <circle cx="45" cy="45" r="32" fill="none" stroke="var(--card-2)" strokeWidth="8" />
        <circle cx="45" cy="45" r="32" fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`} transform="rotate(-90 45 45)" />
        <text x="45" y="41" textAnchor="middle" fill="var(--text)" fontSize="15" fontWeight="500">{displayValue}</text>
        <text x="45" y="56" textAnchor="middle" fill="var(--text-faint)" fontSize="8">{qualityText}</text>
      </svg>
      <div className="stat-sub" style={{ textAlign: 'center', marginTop: 6 }}>{sub}</div>
    </div>
  );
}

export function HumidityBars({ value, recentValues, sub }) {
  const validHumidity = v => Number.isFinite(v) && v >= 0 && v <= 100;
  const known = validHumidity(value);
  const recent = Array.isArray(recentValues) ? recentValues.slice(-7).filter(validHumidity) : [];
  const bars = known ? (recent.length ? recent : [value]) : [];

  return (
    <div className="card stat-card">
      <div className="card-title" style={{ marginBottom: 10 }}>Current humidity</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div aria-hidden="true" className="humidity-bars" style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 46 }}>
          {bars.map((v, i) => (
            <div key={i} style={{
              width: 7,
              height: `${v}%`,
              background: '#2563EB',
              borderRadius: 3
            }} />
          ))}
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="stat-val">{known ? value : '—'}<span style={{ fontSize: 13, color: 'var(--text-faint)', fontWeight: 500 }}> %</span></div>
        </div>
      </div>
      <div className="stat-sub" style={{ marginTop: 6 }}>{sub || (known ? 'Relative humidity' : 'Humidity not reported')}</div>
    </div>
  );
}

export function BatteryDonut({ value, sub }) {
  const known = Number.isFinite(value);
  const pct = known ? Math.max(0, Math.min(100, value)) : 0;
  const color = pct <= 20 ? 'var(--danger)' : pct <= 50 ? 'var(--warning)' : 'var(--success)';

  return (
    <div className="card stat-card">
      <div className="card-title" style={{ marginBottom: 10 }}>Avg battery (fresh nodes)</div>
      <div style={{
        width: 70, height: 70, borderRadius: '50%', margin: '0 auto',
        background: `conic-gradient(${color} 0% ${pct}%, var(--card-2) ${pct}% 100%)`,
        display: 'flex', alignItems: 'center', justifyContent: 'center'
      }}>
        <div style={{
          width: 52, height: 52, borderRadius: '50%', background: 'var(--card)',
          display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}>
          <span style={{ fontSize: known ? 15 : 11, fontWeight: 500, color: 'var(--text)' }}>{known ? `${pct}%` : 'Unknown'}</span>
        </div>
      </div>
      <div className="stat-sub" style={{ textAlign: 'center', marginTop: 8 }}>{sub}</div>
    </div>
  );
} 
