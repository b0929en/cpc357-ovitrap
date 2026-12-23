import { useEffect, useMemo } from 'react';
import L from 'leaflet';
import { Circle, GeoJSON, MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import { Badge, Button, Group, Paper, Stack, Switch, Text } from '@mantine/core';
import { LEVEL_COLORS, LEVEL_NAMES, STATUS, ago, levelColor, levelLabel } from '../lib.js';

// Standard OpenStreetMap tiles, greyed by the .basemap-muted CSS class so the risk colours stand out.
const BASEMAP = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const BASEMAP_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** Marker size grows with the latest egg count; level 3 traps pulse. */
function trapIcon(t, level, eggs) {
  const size = 18 + Math.round(1.2 * Math.sqrt(Math.min(eggs ?? 0, 150)));
  const cls = ['trap-marker', t.is_real ? 'square' : 'round', t.online ? '' : 'offline', level === 3 ? 'pulse' : ''].join(' ');
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div class="${cls}" style="width:${size}px;height:${size}px;background:${levelColor(level)}">${t.trap_id.replace(/^T0?/, '')}</div>`,
  });
}
const addIcon = L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="sug-add">+</div>' });
const removeIcon = L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15], html: '<div class="sug-remove">&times;</div>' });

function FocusCell({ cell }) {
  const map = useMap();
  useEffect(() => {
    if (cell) map.flyToBounds(L.geoJSON(cell.geometry).getBounds(), { maxZoom: 16, duration: 0.6 });
  }, [cell, map]);
  return null;
}

export default function RegionMap({ overview, history, dayIndex, showCells, showAdvisor, onToggleCells, onToggleAdvisor, focusCell, onOpenTrap }) {
  const zoneBounds = useMemo(() => L.geoJSON(overview.zone.geometry).getBounds(), [overview.zone.geometry]);
  const replay = dayIndex != null;
  const levelOf = (t) => (replay ? history.traps[t.trap_id]?.[dayIndex] ?? null : t.level);
  const eggsOf = (t) => (replay ? history.eggs[t.trap_id]?.[dayIndex] ?? null : t.last_eggs);
  const cellStatus = (c) => (replay ? history.cells[c.id]?.[dayIndex] ?? 'none' : c.status);
  const focused = focusCell ? overview.cells.find((c) => c.id === focusCell) : null;

  return (
    <Paper withBorder p={0} style={{ position: 'relative', overflow: 'hidden' }}>
      <MapContainer
        bounds={zoneBounds} boundsOptions={{ padding: [16, 16] }}
        maxBounds={zoneBounds.pad(0.6)} minZoom={13} maxZoom={18}
        style={{ height: 600 }} scrollWheelZoom
      >
        <TileLayer url={BASEMAP} attribution={BASEMAP_ATTR} maxZoom={19} className="basemap-muted" />
        <GeoJSON key="zone" data={overview.zone.geometry}
          style={{ color: '#16213e', weight: 2.5, fillColor: '#16213e', fillOpacity: 0.03 }} interactive={false} />

        {showCells && overview.cells.map((c) => {
          const st = STATUS[cellStatus(c)] || STATUS.none;
          return (
            <GeoJSON
              key={`${c.id}-${cellStatus(c)}`}
              data={c.geometry}
              style={{ color: '#868e96', weight: 0.6, fillColor: st.color, fillOpacity: st.rank === 0 ? 0 : 0.22 }}
              onEachFeature={(f, layer) => layer.bindTooltip(
                `<b>${c.id}</b>: ${st.label}<br>${c.trap_count} trap(s), advisor target ${c.target_traps}`, { sticky: true })}
            />
          );
        })}

        {showAdvisor && overview.suggestions.map((s) => (
          s.kind === 'add' ? (
            <Circle key={`c${s.id}`} center={[s.lat, s.lon]} radius={200}
              pathOptions={{ color: '#4263eb', weight: 1, dashArray: '4 4', fillOpacity: 0.05 }} />
          ) : null
        ))}
        {showAdvisor && overview.suggestions.map((s) => (
          <Marker key={`s${s.id}`} position={[s.lat, s.lon]} icon={s.kind === 'add' ? addIcon : removeIcon} zIndexOffset={-100}>
            <Popup>
              <Text fw={600} size="sm">{s.kind === 'add' ? `Add a trap in ${s.cell_id}` : `Remove ${s.trap_id}`}</Text>
              <Text size="xs" c="dimmed">{s.reason}</Text>
            </Popup>
          </Marker>
        ))}

        {overview.traps.map((t) => {
          const level = levelOf(t);
          const eggs = eggsOf(t);
          return (
            <Marker key={`${t.trap_id}-${level}-${eggs}-${t.online}`} position={[t.lat, t.lon]} icon={trapIcon(t, level, eggs)}>
              <Popup>
                <Stack gap={4}>
                  <Group justify="space-between" gap="xs">
                    <Text fw={700} size="sm">{t.name}</Text>
                    <Badge size="sm" style={{ background: levelColor(level) }}>{levelLabel(level)}</Badge>
                  </Group>
                  <Text size="xs">{eggs ?? '-'} eggs at {replay ? 'that day\u2019s' : 'the latest'} check</Text>
                  {!replay && <Text size="xs" c="dimmed">{t.online ? 'Online' : 'Offline'}, last report {ago(t.last_report)}</Text>}
                  <Text size="xs" c="dimmed">{t.is_real ? 'Real trap' : 'Simulated trap'}, cell {t.cell_id}</Text>
                  <Button size="compact-xs" mt={4} onClick={() => onOpenTrap(t.trap_id)}>Open details</Button>
                </Stack>
              </Popup>
            </Marker>
          );
        })}
        <FocusCell cell={focused} />
      </MapContainer>

      <Paper shadow="sm" p="xs" style={{ position: 'absolute', top: 10, right: 10, zIndex: 500 }}>
        <Stack gap={6}>
          <Switch size="xs" label="Area cells" checked={showCells} onChange={(e) => onToggleCells(e.currentTarget.checked)} />
          <Switch size="xs" label="Placement advisor" checked={showAdvisor} onChange={(e) => onToggleAdvisor(e.currentTarget.checked)} />
        </Stack>
      </Paper>

      <Paper shadow="sm" p="xs" style={{ position: 'absolute', bottom: 22, left: 10, zIndex: 500 }}>
        <Group gap={10}>
          {LEVEL_NAMES.map((n, i) => (
            <Group key={n} gap={4}>
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: LEVEL_COLORS[i], display: 'inline-block' }} />
              <Text size="xs">{i} {n}</Text>
            </Group>
          ))}
        </Group>
        <Text size="xs" c="dimmed">Size = eggs at last check. Square = real trap. Faded = offline.</Text>
      </Paper>
    </Paper>
  );
}
