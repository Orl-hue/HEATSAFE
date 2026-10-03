import React from 'react';

export default function ChartReadings({ title, labels = [], series = [], formatTime = value => value }) {
  return <details className="chart-readings no-print">
    <summary>View {title.toLowerCase()} readings</summary>
    <div className="table-region" role="region" aria-label={`${title} readings`} tabIndex={0}>
      <table>
        <caption>{title} — displayed chart values. Times are in PHT.</caption>
        <thead><tr><th scope="col">Time (PHT)</th>{series.map((item, index) => <th key={index} scope="col">{item.label}{item.unit ? ` (${item.unit})` : ''}</th>)}</tr></thead>
        <tbody>{labels.map((label, index) => <tr key={index}>
          <th scope="row">{formatTime(label)}</th>
          {series.map((item, column) => <td key={column}>{Number.isFinite(item.data?.[index]) ? item.data[index] : '—'}</td>)}
        </tr>)}{!labels.length && <tr><td colSpan={series.length + 1}>No recorded chart values available.</td></tr>}</tbody>
      </table>
    </div>
  </details>;
}
