import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import StatCard from '../components/statcard.jsx';
import HistoricalTrendChart from '../components/HistoricalTrendChart.jsx';
import { Icon } from '../lib/icons.jsx';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { heatCategory, makeChartFromHistory, computeRealTrend } from '../lib/helpers.js';
import { PredictionRing, HumidityBars, BatteryDonut } from '../components/Gaugecards.jsx';
import { latestObservation, formatPht, freshBatterySummary, isFreshNode } from '../lib/operationsUi.mjs';

const dashboardSequence = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.08, delayChildren: 0.04 } },
};
const dashboardItem = {
  hidden: { opacity: 0, y: 16, scale: 0.99 },
  visible: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring', stiffness: 150, damping: 24 } },
};

function AnimatedReading({ value }) {
  const reducedMotion = useReducedMotion();
  const display = value ?? '—';
  return (
    <motion.span
      key={String(display)}
      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0 : 0.3, ease: 'easeOut' }}
    >
      {display}
    </motion.span>
  );
}

export default function Dashboard() {
  const reducedMotion = useReducedMotion();
  const { live, prediction, nodes, alerts, connection, history, nodeHistory, settings } = useHeatsafe();
  const [histMetric, setHistMetric] = useState('temperature');

  const primaryNode = latestObservation(nodes) || {
    name: 'Primary node', id: 'HS-00', temp: live.temperature, hum: live.humidity,
    pres: live.pressure, batt: live.battery, solar: live.solar, status: 'offline'
  };
  const onlineCount = nodes.filter(n => n.status !== 'offline').length;
  const batterySummary = freshBatterySummary(nodes, settings);
  const offlineCount = nodes.filter(n => n.status === 'offline').length;
  const dangerNodeCount = nodes.filter(n => n.cat === 'danger').length;
  const extremeNodeCount = nodes.filter(n => n.cat === 'extreme').length;
  const cautionNodeCount = nodes.filter(n => n.cat === 'caution').length;

  const sourceFresh = connection.status === 'online' && isFreshNode(primaryNode, settings);
  const temperature = sourceFresh && Number.isFinite(primaryNode.temp) ? primaryNode.temp : null;
  const humidity = sourceFresh && Number.isFinite(primaryNode.hum) && primaryNode.hum >= 0 && primaryNode.hum <= 100 ? primaryNode.hum : null;
  const cat = sourceFresh ? heatCategory(live.heatIndex) : {
    label: 'Historical reading — not current conditions', cls: 'b-warning', color: '#B45309',
    desc: 'The latest recorded source is not reporting fresh telemetry. This value cannot establish current risk.',
    action: 'Check site conditions and the approved backup communication channel.',
  };
  const tempSeries = makeChartFromHistory(history, 'temperature', 12);
  const hiSeries = makeChartFromHistory(history, 'heatIndex', 12);
  const humSeries = makeChartFromHistory(history, 'humidity', 12);

  // Series config for the weather.com-style historical trend chart.
  // Each tab shows one or two toggleable lines built from real history.
  const histSeries = {
    temperature: [
      { key: 'temperature', label: 'Temperature', data: tempSeries.data, color: '#F97316' }
    ],
    humidity: [
      { key: 'humidity', label: 'Humidity (%)', data: humSeries.data, color: '#0EA5E9' }
    ],
    heatIndex: [
      { key: 'heatIndex', label: 'Heat index', data: hiSeries.data, color: '#DC2626' }
    ]
  };
  const histUnit = { temperature: '°C', humidity: '%', heatIndex: '°C' };
  const histLabels = {
    temperature: tempSeries.labels,
    humidity: humSeries.labels,
    heatIndex: hiSeries.labels,
  }[histMetric] || [];
  const selectedTrend = {
    temperature: tempSeries,
    humidity: humSeries,
    heatIndex: hiSeries,
  }[histMetric] || tempSeries;

  const sourceHistory = nodeHistory?.[primaryNode.id];
  const trendSteps = Math.min(5, Math.max(1, (sourceHistory?.temperature?.length || 0) - 1));
  const tempTrend = computeRealTrend(sourceHistory, 'temperature', temperature, trendSteps, '°');
  const recentHumidity = sourceFresh && Array.isArray(sourceHistory?.humidity) ? sourceHistory.humidity.slice(-7) : [];
  const recentAlerts = alerts.slice(0, 3);

  if (!nodes.length) {
    return (
      <motion.div className="page active dashboard-page" variants={dashboardSequence} initial={reducedMotion ? false : 'hidden'} animate="visible">
        <motion.div className="page-head" variants={dashboardItem}>
          <div><span className="dashboard-eyebrow">Campus heat safety</span><h1>Dashboard overview</h1><p>Live telemetry from the sensor ingest pipeline</p></div>
          <div className="badge b-danger"><Icon name="wifioff" />Telemetry offline</div>
        </motion.div>
        <motion.div className="card telemetry-empty-state" variants={dashboardItem}>
          <h2 style={{ marginBottom: 8 }}>Waiting for sensor telemetry</h2>
          <p style={{ color: 'var(--text-faint)', margin: 0 }}>
            No sensor nodes have reported yet. Verify the device URL and sensor API key.
          </p>
        </motion.div>
      </motion.div>
    );
  }

  return (
    <motion.div className="page active dashboard-page" variants={dashboardSequence} initial={reducedMotion ? false : 'hidden'} animate="visible">
      <motion.div className="page-head" variants={dashboardItem}>
        <div><span className="dashboard-eyebrow">Campus heat safety</span><h1>Monitoring overview</h1><p>Latest local observation · {primaryNode.name} ({primaryNode.id}) · {formatPht(primaryNode.lastSeen)}</p></div>
        <div className={`badge ${connection.status === 'online' ? 'b-success' : 'b-danger'}`}>
          <Icon name={connection.status === 'online' ? 'check' : 'wifioff'} style={{ width: 12, height: 12 }} />
          {connection.status === 'online' ? 'Live telemetry connected' : 'Telemetry offline'}
        </div>
      </motion.div>

      {/* Hero: the one number that matters most, given real focal weight instead
          of competing equally with nine other boxes. */}
      <motion.div className="card hero-card" variants={dashboardItem}>
        <motion.div className="hero-badge" style={{ position: 'relative' }} animate={{ backgroundColor: cat.color + '1a', color: cat.color }} transition={{ duration: reducedMotion ? 0 : 0.45, ease: 'easeOut' }}>
          <div className="v"><AnimatedReading value={live.heatIndex} /></div>
          <span style={{ position: 'absolute', top: 12, right: 14, fontSize: 11, fontWeight: 600, opacity: 0.85 }}>°C</span>
          <div className="u">{sourceFresh ? 'heat index' : 'last recorded index'}</div>
        </motion.div>
        <div className="hero-body">
          <motion.div key={cat.label} className={`badge ${cat.cls}`} style={{ marginBottom: 10 }} initial={reducedMotion ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reducedMotion ? 0 : 0.25, ease: 'easeOut' }}>{cat.label}</motion.div>
          <p className="hero-desc">{cat.desc}</p>
          <p className="hero-action"><strong>Recommended:</strong> {cat.action}</p>
          {sourceFresh && <div className="pagasa-scale">
            <div className="pagasa-scale-track">
              <div
                className="pagasa-scale-marker"
                style={{
                  left: `${(() => {
                    const hi = live.heatIndex;
                    const dThresh = settings?.dangerThreshold ?? 42;
                    const eThresh = settings?.extremeThreshold ?? 52;
                    const scaleMax = eThresh + 8;
                    // Piecewise mapping so the marker aligns with the 33/66 color zones:
                    //   Caution  (0–33%)  → 0° .. dThresh
                    //   Danger   (33–66%) → dThresh .. eThresh
                    //   Extreme  (66–100%) → eThresh .. scaleMax
                    if (hi <= dThresh) return (hi / dThresh) * 33;
                    if (hi <= eThresh) return 33 + ((hi - dThresh) / (eThresh - dThresh)) * 33;
                    return 66 + Math.min(34, ((hi - eThresh) / (scaleMax - eThresh)) * 34);
                  })()}%`
                }}
                title={`Current: ${live.heatIndex}°C`}
              />
            </div>
            <div className="pagasa-scale-labels">
              <span>Below danger</span>
              <span>Danger ({settings?.dangerThreshold ?? 42}°)</span>
              <span>Extreme ({settings?.extremeThreshold ?? 52}°)</span>
            </div>
          </div>}
        </div>
        <PredictionRing
          value={prediction.heatIndex}
          available={prediction.available === true}
          quality={prediction.quality}
          sub={prediction.available === true ? `Forecast · ${prediction.time}` : prediction.reason || 'Forecast unavailable'}
          color="#0D8598"
        />
      </motion.div>

      {/* Secondary metrics — trimmed to what isn't already in the hero above. */}
      <motion.div className="grid grid-4 dashboard-metrics" style={{ marginTop: 14 }} variants={dashboardSequence}>
        <motion.div variants={dashboardItem}><StatCard icon="thermo" label="Temperature" value={<AnimatedReading value={temperature} />} unit="°C" sub={temperature !== null ? primaryNode.name : sourceFresh ? 'Temperature not reported' : 'Waiting for fresh telemetry'} trend={tempTrend.direction} trendVal={tempTrend.label} color="#F97316" /></motion.div>
        <motion.div variants={dashboardItem}><HumidityBars value={humidity} recentValues={recentHumidity} sub={humidity !== null ? `Relative humidity · ${primaryNode.name}` : sourceFresh ? 'Humidity not reported' : 'Waiting for fresh telemetry'} /></motion.div>
        <motion.div variants={dashboardItem}><BatteryDonut value={batterySummary.average} sub={`${batterySummary.count}/${nodes.length} with fresh battery readings · ${batterySummary.lowCount} low`} /></motion.div>
        <motion.div variants={dashboardItem}><StatCard icon="bell" label="Recent alerts" value={<AnimatedReading value={alerts.length} />} sub={alerts.length ? 'Reports to review' : 'No alerts reported'} color="#16A6BE" /></motion.div>
      </motion.div>

      <motion.div className="dashboard-insights" variants={dashboardSequence}>
        <motion.section className="dashboard-trends" aria-labelledby="dashboard-trends-heading" variants={dashboardItem}>
          <h2 className="section-title" id="dashboard-trends-heading"><Icon name="chart" />Network trends</h2>
          <div className="card chart-card" style={{ padding: 0 }}>
            <HistoricalTrendChart
              metric={histMetric}
              onMetricChange={setHistMetric}
              labels={histLabels}
              series={histSeries[histMetric]}
              unit={histUnit[histMetric]}
              dangerThreshold={settings?.dangerThreshold ?? 42}
              extremeThreshold={settings?.extremeThreshold ?? 52}
              periodLabel={selectedTrend.granularity === 'hourly' ? 'Hourly averages' : 'Recorded minute readings'}
              pointLabel={selectedTrend.granularity === 'hourly' ? 'Hours' : 'Readings'}
              lightSurface
            />
          </div>
        </motion.section>

        <motion.section className="dashboard-network" aria-labelledby="dashboard-network-heading" variants={dashboardItem}>
          <h2 className="section-title" id="dashboard-network-heading"><Icon name="nodes" />Network status</h2>
          <div className="grid grid-2">
            <div className="card">
              <div className="card-title">Nodes by category</div>
              <div className="node-breakdown">
                <div className="node-breakdown-row">
                  <span className="dot" style={{ background: 'var(--success)' }} />
                  <span className="lbl">Below configured danger</span>
                  <span className="val">{cautionNodeCount}</span>
                </div>
                <div className="node-breakdown-row">
                  <span className="dot" style={{ background: 'var(--danger)' }} />
                  <span className="lbl">Danger</span>
                  <span className="val">{dangerNodeCount}</span>
                </div>
                <div className="node-breakdown-row">
                  <span className="dot" style={{ background: 'var(--extreme)' }} />
                  <span className="lbl">Extreme</span>
                  <span className="val">{extremeNodeCount}</span>
                </div>
                <div className="node-breakdown-row">
                  <span className="dot" style={{ background: 'var(--text-faint)' }} />
                  <span className="lbl">Offline</span>
                  <span className="val">{offlineCount}</span>
                </div>
              </div>
              <div className="card-title" style={{ marginTop: 16 }}>Fleet health</div>
              <div className="live-row"><span className="lbl"><Icon name="wifi" />Online devices</span><span className="val">{onlineCount} / {nodes.length}</span></div>
              <div className="live-row"><span className="lbl"><Icon name="mail" />Last ingest</span><span className="val">{connection.lastSync}</span></div>
            </div>

            <div className="card">
              <div className="card-title">Recent alerts</div>
              {recentAlerts.length ? recentAlerts.map((a, i) => (
                <div className="alert-item" key={i} style={{ padding: '10px 0' }}>
                  <div className="alert-ic" style={{ background: cat.color + '1a' }}>
                    <Icon name="alert" />
                  </div>
                  <div className="alert-body">
                    <div className="row1"><span className="title">{a.title}</span><span className="time">See receipt details below</span></div>
                    <div className="desc">{a.desc}</div>
                  </div>
                </div>
              )) : (
                <div style={{ padding: '20px 0', textAlign: 'center', color: 'var(--text-faint)' }}>No alerts yet.</div>
              )}
            </div>
          </div>
          </motion.section>
      </motion.div>
    </motion.div>
  );
}
