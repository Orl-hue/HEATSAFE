import React, { useMemo } from 'react';
import { Icon } from '../lib/icons.jsx';
import DualLineChart from '../components/DualLineChart.jsx';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { heatCategory } from '../lib/helpers.js';

function metric(value, unit) {
  return value !== null && value !== undefined && Number.isFinite(Number(value)) ? `${Number(value).toFixed(1)} ${unit}` : '—';
}

function localTime(value, fallback = '—') {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit' }) + ' PHT';
}

function qualityLabel(quality) {
  return quality && quality !== 'unavailable'
    ? `${quality.charAt(0).toUpperCase()}${quality.slice(1)} history coverage`
    : 'Unavailable';
}

export default function AIPrediction() {
  const { prediction } = useHeatsafe();
  const available = prediction?.available === true;
  const risk = heatCategory(available ? prediction.heatIndex : null);
  const observations = Array.isArray(prediction?.observations) ? prediction.observations : [];

  const chart = useMemo(() => {
    const valid = observations
      .map((entry) => ({ timestamp: entry?.timestamp, heatIndex: Number(entry?.heatIndex) }))
      .filter((entry) => entry.timestamp && Number.isFinite(entry.heatIndex));
    if (valid.length < 2) return null;

    const labels = valid.map((entry) => Date.parse(entry.timestamp));
    const actual = valid.map((entry) => entry.heatIndex);
    const predicted = Array(valid.length).fill(null);

    if (available && Number.isFinite(Number(prediction.heatIndex)) && prediction.validAt) {
      labels.push(Date.parse(prediction.validAt));
      actual.push(null);
      predicted[predicted.length - 1] = valid[valid.length - 1].heatIndex;
      predicted.push(Number(prediction.heatIndex));
    }

    return { labels, actual, predicted };
  }, [available, observations, prediction?.heatIndex, prediction?.validAt]);

  const direction = prediction?.direction || 'steady';
  const trendIcon = direction === 'falling' ? 'trenddown' : direction === 'rising' ? 'trendup' : 'clock';
  const statusText = available ? 'Forecast ready' : prediction?.status === 'stale' ? 'Telemetry stale' : 'Collecting data';

  return (
    <div className="page active">
      <div className="page-head">
        <div>
          <h1>Safety forecast</h1>
          <p>Temperature, humidity, and heat-index outlook from recent readings at the source sensor</p>
        </div>
        <div className={`badge ${available ? 'b-success' : 'b-warning'}`}>
          <Icon name={available ? 'check' : 'clock'} />{statusText}
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <div className="card-title">Forecast — {prediction?.time || '+30 min'}</div>
          {available ? (
            <div style={{ marginTop: 10 }}>
              <div className="live-row"><span className="lbl"><Icon name="thermo" />Predicted temperature</span><span className="val">{metric(prediction.temperature, '°C')}</span></div>
              <div className="live-row"><span className="lbl"><Icon name="droplet" />Predicted humidity</span><span className="val">{metric(prediction.humidity, '%')}</span></div>
              <div className="live-row"><span className="lbl"><Icon name="sun" />Predicted heat index</span><span className="val">{metric(prediction.heatIndex, '°C')}</span></div>
              <div className="live-row"><span className="lbl">Predicted PAGASA band</span><span className={`badge ${risk.cls}`}>{risk.label}</span></div>
              <div className="live-row"><span className="lbl"><Icon name="clock" />Valid at</span><span className="val">{localTime(prediction.validAt)}</span></div>
              <div className={`trend ${direction === 'falling' ? 'down' : 'up'}`} style={{ marginTop: 12 }}>
                <Icon name={trendIcon} />Forecast is {direction} · {qualityLabel(prediction.quality)}
              </div>
            </div>
          ) : (
            <div className="hist-empty" style={{ minHeight: 180 }}>
              <div>
                <strong>{statusText}</strong>
                <div style={{ marginTop: 8 }}>{prediction?.reason || 'Waiting for fresh sensor telemetry.'}</div>
              </div>
            </div>
          )}
        </div>

        <div className="card chart-card">
          <div className="card-title">Source-node heat-index trend</div>
          {chart ? (
            <DualLineChart labels={chart.labels} actual={chart.actual} predicted={chart.predicted} timestamps />
          ) : (
            <div className="hist-empty" style={{ minHeight: 220 }}>
              At least two fresh readings from the same node are needed to draw the forecast trend.
            </div>
          )}
        </div>
      </div>

      <div className="section-title"><Icon name="sliders" />Forecast details</div>
      <div className="card">
        <div className="live-row"><span className="lbl">Method</span><span className="val">{prediction?.method || 'Time-aware node trend + NWS heat-index equation'}</span></div>
        <div className="live-row"><span className="lbl">Source node</span><span className="val">{prediction?.nodeName || prediction?.nodeId || '—'}</span></div>
        <div className="live-row"><span className="lbl">Observation window</span><span className="val">{Number(prediction?.observedMinutes || 0).toFixed(1)} min</span></div>
        <div className="live-row"><span className="lbl">Samples used</span><span className="val">{prediction?.sampleCount ?? 0}</span></div>
        <div className="live-row"><span className="lbl">Generated</span><span className="val">{localTime(prediction?.generatedAt)}</span></div>
        <div className="live-row"><span className="lbl">Version</span><span className="val mono">{prediction?.modelVersion || '—'}</span></div>
        <p style={{ color: 'var(--text-faint)', fontSize: 12, margin: '14px 0 0' }}>
          This is an experimental trend baseline, not the thesis Random Forest model or an official PAGASA forecast. Prediction alerts remain disabled until a model is validated against real held-out observations.
        </p>
      </div>
    </div>
  );
}
