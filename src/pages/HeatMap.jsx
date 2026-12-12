import React, { useEffect } from 'react';
import L from 'leaflet';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { getNodeSeverity, toMapCoordinates } from '../lib/helpers.js';

function pinIcon(color, label) {
  const safeLabel = String(label).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const html = `<div class="sensor-pin"><div class="pin-core" style="background:${color}"></div><div class="pin-label">${safeLabel}</div></div>`;
  return L.divIcon({ html, className: 'leaflet-null-icon', iconSize: [40, 28], iconAnchor: [20, 28] });
}

function FitSensorBounds({ positions, positionKey }) {
  const map = useMap();
  useEffect(() => {
    if (positions.length === 1) map.setView(positions[0], 17);
    else if (positions.length > 1) map.fitBounds(L.latLngBounds(positions), { padding: [36, 36], maxZoom: 17 });
  }, [map, positionKey]);
  return null;
}

export default function HeatMap() {
  const { nodes } = useHeatsafe();
  const located = nodes
    .map(node => ({ node, position: toMapCoordinates(node) }))
    .filter(item => item.position);
  const positions = located.map(item => item.position);
  const positionKey = positions.map(([latitude, longitude]) => `${latitude},${longitude}`).join(';');

  return (
    <div className="page active">
      <div className="page-head">
        <div><h1>Heat map</h1><p>Verified locations reported by deployed sensor nodes · sensor colors use fixed PAGASA heat-index bands, not alarm thresholds</p></div>
      </div>
      <div className="map-wrap">
        <p style={{ padding: '0 16px' }}>{located.length} of {nodes.length} sensor nodes report surveyed WGS84 coordinates. The map uses only the configured sensor locations.</p>
        {located.length ? (
          <MapContainer center={positions[0]} zoom={17} style={{ width: '100%', height: 420 }}>
            <FitSensorBounds positions={positions} positionKey={positionKey} />
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' maxZoom={19} />
            {located.map(({ node, position }) => {
              const severity = getNodeSeverity(node);
              return (
                <Marker key={node.id} position={position} icon={pinIcon(severity.color, node.id)}>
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
          </MapContainer>
        ) : (
          <div className="map-empty" role="status">
            No surveyed coordinates are configured for the current sensor nodes. Add the new WGS84 location to each device before showing it on the map.
          </div>
        )}
        <div className="legend-row">
          <span><span className="legend-dot" style={{ background: '#22C55E' }} />Below caution range</span>
          <span><span className="legend-dot" style={{ background: '#FACC15' }} />Caution</span>
          <span><span className="legend-dot" style={{ background: '#FACC15' }} />Extreme caution</span>
          <span><span className="legend-dot" style={{ background: '#F97316' }} />Danger</span>
          <span><span className="legend-dot" style={{ background: '#DC2626' }} />Extreme danger</span>
          <span><span className="legend-dot" style={{ background: '#5B6B85' }} />Offline</span>
          <span style={{ marginLeft: 'auto', color: 'var(--text-faint)' }}>Click a sensor marker for node details</span>
        </div>
      </div>
    </div>
  );
}
