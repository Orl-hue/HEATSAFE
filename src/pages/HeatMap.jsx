import React from 'react';
import L from 'leaflet';
import { MapContainer, TileLayer, Marker, CircleMarker, Popup } from 'react-leaflet';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { getNodeSeverity, toMapCoordinates } from '../lib/helpers.js';

const SCHOOL_COORDINATES = [7.4537528, 125.8174286];

function pinIcon(color, label) {
  const safeLabel = String(label).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const html = `<div class="sensor-pin"><div class="pin-core" style="background:${color}"></div><div class="pin-label">${safeLabel}</div></div>`;
  return L.divIcon({ html, className: 'leaflet-null-icon', iconSize: [40, 28], iconAnchor: [20, 28] });
}

export default function HeatMap() {
  const { nodes } = useHeatsafe();
  const located = nodes.filter((node) => toMapCoordinates(node));

  return (
    <div className="page active">
      <div className="page-head">
        <div><h1>Heat map</h1><p>St. Mary's College campus and reported sensor locations · sensor colors use fixed PAGASA heat-index bands, not alarm thresholds</p></div>
      </div>
      <div className="map-wrap">
        <p style={{ padding: '0 16px' }}>The school campus marker is the map reference point. {located.length} of {nodes.length} sensor nodes have geographic coordinates; verify device positions on site.</p>
        <MapContainer center={SCHOOL_COORDINATES} zoom={17} style={{ width: '100%', height: 420 }}>
          <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' maxZoom={19} />
          {located.map(node => {
            const severity = getNodeSeverity(node);
            return (
              <Marker key={node.id} position={toMapCoordinates(node)} icon={pinIcon(severity.color, node.id)}>
                <Popup>
                  <strong>{node.name}</strong><br />
                  <span><b>Node:</b> {node.id}</span><br />
                  <span><b>Status:</b> {severity.label}</span><br />
                  <span><b>Temp:</b> {node.temp} °C</span><br />
                  <span><b>Humidity:</b> {node.hum} %</span><br />
                  <span><b>Heat index:</b> {node.hi}</span><br />
                  <span><b>Battery:</b> {node.batt} %</span>
                </Popup>
              </Marker>
            );
          })}
          <CircleMarker center={SCHOOL_COORDINATES} radius={10} pathOptions={{ color: '#F4C542', weight: 4, fillColor: '#0033A0', fillOpacity: 1 }}>
            <Popup>
              <strong>St. Mary's College of Tagum Inc.</strong><br />
              <span>School campus reference point</span>
            </Popup>
          </CircleMarker>
        </MapContainer>
        <div className="legend-row">
          <span><span className="legend-dot" style={{ background: '#0033A0', border: '2px solid #F4C542', width: 11, height: 11 }} />School campus</span>
          <span><span className="legend-dot" style={{ background: '#22C55E' }} />Below caution range</span>
          <span><span className="legend-dot" style={{ background: '#FACC15' }} />Caution</span>
          <span><span className="legend-dot" style={{ background: '#FACC15' }} />Extreme caution</span>
          <span><span className="legend-dot" style={{ background: '#F97316' }} />Danger</span>
          <span><span className="legend-dot" style={{ background: '#DC2626' }} />Extreme danger</span>
          <span><span className="legend-dot" style={{ background: '#5B6B85' }} />Offline</span>
          <span style={{ marginLeft: 'auto', color: 'var(--text-faint)' }}>Click the campus marker or a node for details</span>
        </div>
      </div>
    </div>
  );
}
