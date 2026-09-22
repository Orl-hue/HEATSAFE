import React, { useEffect, useRef, useState } from 'react';
import { historyFilters, historicalCsv, historyReportTable } from '../lib/historyReports.mjs';
import { formatPht } from '../lib/operationsUi.mjs';
import { operationsRequest } from '../lib/api.js';
import { HEAT_RISK_LABELS } from '../../shared/heatRisk.mjs';
import { useToast } from '../hooks/useToast.jsx';

const MAX_LOADED = 5000;
const todayPht = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);

export default function HistoricalReports({ nodes, onBack }) {
  const [form, setForm] = useState({ kind: 'readings', nodeId: '', fromDate: todayPht(), toDate: todayPht() });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(null);
  const showToast = useToast();
  useEffect(() => () => request.current?.abort(), []);

  function update(key, value) {
    request.current?.abort(); request.current = null;
    setForm(previous => ({ ...previous, [key]: value }));
    setResult(null); setError(''); setBusy(false);
  }

  async function load(more = false) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError('');
    if (!more) setResult(null);
    try {
      const filters = historyFilters(form);
      const params = new URLSearchParams({ ...filters, limit: String(Math.min(500, MAX_LOADED - (more ? result.rows.length : 0))) });
      if (more) params.set('cursor', result.nextCursor);
      const response = await fetch(`/api/history?${params}`, { credentials: 'include', signal: controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(response.status === 401 ? 'Session expired. Sign in again before retrieving history.' : data.error || 'Unable to load historical records');
      if (!Array.isArray(data.rows) || data.kind !== filters.kind) throw new Error('Invalid historical response');
      if (request.current !== controller) return;
      setResult({ ...data, filters, rows: more ? [...result.rows, ...data.rows] : data.rows });
    } catch (failure) {
      if (request.current === controller && failure.name !== 'AbortError') setError(failure.message);
    } finally { if (request.current === controller) setBusy(false); }
  }

  async function exportReport(format) {
    if (!result?.rows.length || exporting || busy) return;
    setExporting(true);
    try {
      await operationsRequest('exports', { format, history: result.filters, rowCount: result.rows.length, partial: Boolean(result.nextCursor) });
      if (format === 'print') { window.print(); return; }
      const suffix = result.nextCursor ? '-partial' : '';
      const filename = `heatsafe-${result.kind}${suffix}-${Date.now()}`;
      if (format === 'xlsx') {
        const XLSX = await import('xlsx');
        const { columns, rows } = historyReportTable(result);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([columns, ...rows]), 'Historical records');
        XLSX.writeFile(workbook, `${filename}.xlsx`);
      } else {
        const url = URL.createObjectURL(new Blob([historicalCsv(result)], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a'); link.href = url; link.download = `${filename}.csv`;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      showToast(`Exported ${result.rows.length} loaded ${result.kind}${result.nextCursor ? ' (partial range)' : ''}`);
    } catch (failure) { showToast(`Export blocked: ${failure.message}`); }
    finally { setExporting(false); }
  }

  const forecast = result?.kind === 'forecasts';
  return <div className="page active">
    <div className="page-head no-print"><div><h1>Historical reports</h1><p>Archived readings and forecasts; Philippine-date filters</p></div>
      <button className="tb-btn ghost" onClick={onBack} disabled={exporting}>Back to snapshot</button></div>
    <form className="card archive-filter no-print" onSubmit={event => { event.preventDefault(); load(); }}>
      <div className="grid grid-2">
        <label>Record type<select aria-label="Record type" value={form.kind} disabled={exporting} onChange={e => update('kind', e.target.value)}><option value="readings">Sensor readings</option><option value="forecasts">Issued forecasts</option></select></label>
        <label>Node ID (optional)<input value={form.nodeId} disabled={exporting} list="archive-node-list" placeholder="All nodes" maxLength={64} onChange={e => update('nodeId', e.target.value)} /></label>
        <label>Start date (PHT)<input type="date" required value={form.fromDate} disabled={exporting} onChange={e => update('fromDate', e.target.value)} /></label>
        <label>End date (PHT, inclusive)<input type="date" required value={form.toDate} disabled={exporting} onChange={e => update('toDate', e.target.value)} /></label>
      </div>
      <datalist id="archive-node-list">{nodes.map(node => <option key={node.id} value={node.id}>{node.name}</option>)}</datalist>
      <p>Up to 31 days per query. Readings use server receipt time; forecasts use issue time. No records are invented for periods before archival was enabled.</p>
      <button className="tb-btn" type="submit" disabled={busy || exporting}>{busy ? 'Loading history…' : 'Load historical records'}</button>
    </form>
    {error && <div className="card no-print" role="alert">{error}{result && ' Previously loaded records remain below; the requested next page was not loaded.'}</div>}
    <div className="card" id="print-report-root" aria-busy={busy}>
      <h2>Historical record preview</h2>
      {!result ? <p>Choose filters and load records. Historical storage must be configured by an administrator.</p> : <>
        <p>From {formatPht(result.from)} to {formatPht(result.to)} (end exclusive) · {result.nodeId || 'All nodes'} · {result.rows.length} loaded</p>
        <p role="status">{result.nextCursor ? 'Partial result: more records exist. Exports include loaded records only.' : 'All matching records in the selected range are loaded.'}</p>
        <p>Generated {formatPht(result.generatedAt)}. Local HEATSAFE data, not an official PAGASA bulletin. Archived forecasts may be unvalidated and must not be treated as current warnings.</p>
        <div className="toolbar no-print">
          {['csv', 'xlsx', 'print'].map(format => <button key={format} className="tb-btn ghost" disabled={!result.rows.length || busy || exporting} onClick={() => exportReport(format)}>
            {format === 'print' ? 'Print / save historical PDF' : `Export loaded ${format.toUpperCase()}`}</button>)}
        </div>
        {!result.rows.length ? <p>No archived records match this range.</p> : <div className="table-region" role="region" aria-label="Historical report records" tabIndex={0}><table>
          <thead><tr><th>Record</th><th>Node</th><th>{forecast ? 'Issued (PHT)' : 'Received (PHT)'}</th>{forecast ? <th>Target (PHT)</th> : <><th>Temp °C</th><th>Humidity %</th></>}<th>HI °C</th><th>PAGASA band</th>{forecast && <><th>Model</th><th>Validation</th></>}</tr></thead>
          <tbody>{result.rows.map(row => <tr key={row.id}><td>{row.id}</td><td>{row.nodeId}</td><td>{formatPht(forecast ? row.issuedAt : row.receivedAt)}</td>
            {forecast ? <td>{formatPht(row.targetAt)}</td> : <><td>{row.temperature}</td><td>{row.humidity}</td></>}<td>{row.heatIndex}</td><td>{HEAT_RISK_LABELS[row.riskCategory] || 'Unavailable'}</td>
            {forecast && <><td>{row.modelVersion}</td><td>{row.validationStatus}</td></>}</tr>)}</tbody>
        </table></div>}
        {result.nextCursor && <div className="no-print"><button className="tb-btn" disabled={busy || exporting || result.rows.length >= MAX_LOADED} onClick={() => load(true)}>Load next page</button>
          {result.rows.length >= MAX_LOADED && <p>Preview limit reached (5,000 records). Narrow the date range or select one node to retrieve a complete report.</p>}</div>}
      </>}
    </div>
  </div>;
}
