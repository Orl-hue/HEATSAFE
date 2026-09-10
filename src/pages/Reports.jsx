import React, { useMemo, useState } from 'react';
import HistoricalReports from '../components/HistoricalReports.jsx';
import { Icon } from '../lib/icons.jsx';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { useToast } from '../hooks/useToast.jsx';
import { REPORT_COLUMNS, buildReportRows, reportCsv } from '../lib/reporting.mjs';
import { operationsRequest } from '../lib/api.js';
import { heatCategory } from '../lib/helpers.js';

// Triggers a real file download from in-memory data — no server round trip
// needed, this runs entirely in the browser.
function downloadBlob(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function Reports() {
  const { nodes } = useHeatsafe();
  const showToast = useToast();
  const [historical, setHistorical] = useState(false);

  const generatedAt = useMemo(
    () => new Date().toISOString(),
    [nodes]
  );

  async function handleExportCsv() {
    try { await operationsRequest('exports', { format: 'csv' }); }
    catch (error) { showToast(`Export blocked: ${error.message}`); return; }
    const csv = reportCsv(nodes, generatedAt);
    downloadBlob(`heatsafe-report-${Date.now()}.csv`, csv, 'text/csv;charset=utf-8;');
    showToast(`CSV exported — ${nodes.length} node(s)`);
  }

  async function handleExportExcel() {
    try {
      await operationsRequest('exports', { format: 'xlsx' });
      // Dynamically imported so it's only pulled into the bundle when
      // actually used, rather than bundled into the initial page load.
      const XLSX = await import('xlsx');
      const worksheet = XLSX.utils.aoa_to_sheet([REPORT_COLUMNS, ...buildReportRows(nodes, generatedAt)]);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'HEATSAFE Report');
      XLSX.writeFile(workbook, `heatsafe-report-${Date.now()}.xlsx`);
      showToast(`Excel file exported — ${nodes.length} node(s)`);
    } catch (err) {
      console.warn(err);
      showToast('Unable to generate Excel file');
    }
  }

  async function handlePrint() {
    try { await operationsRequest('exports', { format: 'print' }); }
    catch (error) { showToast(`Print blocked: ${error.message}`); return; }
    // Real browser print — the print dialog's "Save as PDF" destination
    // genuinely produces a PDF of the report card (see the @media print
    // rules in styles.css that hide everything except #print-report-root).
    window.print();
  }

  if (historical) return <HistoricalReports nodes={nodes} onBack={() => setHistorical(false)} />;
  return (
    <div className="page active">
      <div className="page-head">
        <div><h1>Reports</h1><p>Generate and export monitoring reports</p></div>
        <button className="tb-btn no-print" onClick={() => setHistorical(true)}>Historical records</button>
      </div>
      <div className="grid grid-3 no-print">
        <button className="card report-card" type="button" onClick={handlePrint}>
          <div className="report-ic"><Icon name="file" /></div>
          <div><div style={{ fontWeight: 500, fontSize: 13.5 }}>PDF report</div><div style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>Print / save as PDF</div></div>
        </button>
        <button className="card report-card" type="button" onClick={handleExportExcel}>
          <div className="report-ic"><Icon name="table" /></div>
          <div><div style={{ fontWeight: 500, fontSize: 13.5 }}>Excel export</div><div style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>Current node readings (.xlsx)</div></div>
        </button>
        <button className="card report-card" type="button" onClick={handleExportCsv}>
          <div className="report-ic"><Icon name="download" /></div>
          <div><div style={{ fontWeight: 500, fontSize: 13.5 }}>CSV export</div><div style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>Current node readings (.csv)</div></div>
        </button>
      </div>

      <div className="section-title no-print"><Icon name="eye" />Report preview</div>
      <div className="card" id="print-report-root">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <div style={{ fontWeight: 600, fontFamily: "'Space Grotesk'", fontSize: 15 }}>HEATSAFE snapshot report</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>Generated {new Date(generatedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} PHT · {nodes.length} node(s) · latest recorded readings</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }} className="no-print">
            <button className="tb-btn ghost" onClick={handlePrint}><Icon name="print" />Print</button>
            <button className="tb-btn" onClick={handleExportCsv}><Icon name="download" />Download CSV</button>
          </div>
        </div>
        <div className="table-region" role="region" aria-label="Report preview readings" tabIndex={0}><table>
          <thead><tr><th>Node</th><th>Last received (PHT)</th><th>Status</th><th>Temp</th><th>Humidity</th><th>Heat index</th><th>Battery</th><th>PAGASA band of last reading</th></tr></thead>
          <tbody>
            {nodes.map(n => (
              <tr key={n.id}>
                <td className="strong">{n.name} <span className="mono" style={{ color: 'var(--text-faint)' }}>{n.id}</span></td>
                <td>{n.lastSeen && Number.isFinite(Date.parse(n.lastSeen)) ? new Date(n.lastSeen).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) : 'Unknown'}</td>
                <td><span className={`badge ${n.status === 'online' ? 'b-success' : n.status === 'low-battery' ? 'b-warning' : 'b-danger'}`}>{n.status}</span></td>
                <td>{n.temp} °C</td>
                <td>{n.hum} %</td>
                <td>{n.hi === '—' ? '—' : `${n.hi} °C`}</td>
                <td>{n.batt} %</td>
                <td>{heatCategory(n.hi).label}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 12 }}>
          Local HEATSAFE observations; heat index is calculated from temperature and humidity. This is not an official PAGASA bulletin. Offline nodes show historical values, not current conditions. Export timestamps use UTC; this preview uses Philippine time.
        </div>
      </div>
    </div>
  );
}
