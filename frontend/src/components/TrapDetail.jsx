import { useCallback, useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { GeoJSON, MapContainer, Marker, TileLayer } from 'react-leaflet';
import {
  Alert, Badge, Button, Center, Grid, Group, List, Loader, NumberInput, Paper, SegmentedControl,
  SimpleGrid, Stack, Text, TextInput, Title,
} from '@mantine/core';
import { IconArrowLeft } from '@tabler/icons-react';
import {
  Area, Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, ReferenceArea, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { LEVEL_COLORS, ago, api, fmtDay, fmtHour, levelColor, levelLabel } from '../lib.js';

const BASEMAP = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

function Big({ label, value, color, sub }) {
  return (
    <Paper withBorder p="sm">
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>{label}</Text>
      <Text fz={28} fw={700} lh={1.2} c={color}>{value}</Text>
      {sub && <Text size="xs" c="dimmed">{sub}</Text>}
    </Paper>
  );
}
function Small({ label, value, sub }) {
  return (
    <Paper withBorder p="xs">
      <Text size="xs" c="dimmed">{label}</Text>
      <Text fw={700}>{value}</Text>
      {sub && <Text size="xs" c="dimmed">{sub}</Text>}
    </Paper>
  );
}

function MiniMap({ trap, zone, level }) {
  const icon = L.divIcon({
    className: '', iconSize: [22, 22], iconAnchor: [11, 11],
    html: `<div class="trap-marker ${trap.is_real ? 'square' : 'round'}" style="width:22px;height:22px;background:${levelColor(level)}">${trap.trap_id.replace(/^T0?/, '')}</div>`,
  });
  return (
    <Paper withBorder p={0} style={{ overflow: 'hidden', height: '100%', minHeight: 220 }}>
      <MapContainer key={trap.trap_id} center={[trap.lat, trap.lon]} zoom={15} style={{ height: '100%', minHeight: 220 }}
        zoomControl={false} dragging={false} scrollWheelZoom={false} doubleClickZoom={false}>
        <TileLayer url={BASEMAP} className="basemap-muted" />
        <GeoJSON data={zone} style={{ color: '#16213e', weight: 2, fillOpacity: 0.03 }} interactive={false} />
        <Marker position={[trap.lat, trap.lon]} icon={icon} />
      </MapContainer>
    </Paper>
  );
}

function ClimateChart({ trapId }) {
  const [range, setRange] = useState('24h');
  const [rows, setRows] = useState([]);
  useEffect(() => {
    api(`/api/traps/${encodeURIComponent(trapId)}/series?range=${range}`).then(setRows).catch(() => setRows([]));
  }, [trapId, range]);
  const fmt = (t) => (range === '24h' ? fmtHour(t) : fmtDay(t));
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="xs">
        <div>
          <Title order={5}>Climate</Title>
          <Text size="xs" c="dimmed">Shaded band: air temperature range favourable for breeding (25 to 32 °C)</Text>
        </div>
        <SegmentedControl size="xs" value={range} onChange={setRange}
          data={[{ label: '24 h', value: '24h' }, { label: '7 days', value: '7d' }, { label: '30 days', value: '30d' }]} />
      </Group>
      <div style={{ height: 280 }}>
        <ResponsiveContainer>
          <ComposedChart data={rows} margin={{ top: 6, right: 8, left: -8, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e9ecef" />
            <XAxis dataKey="t" tickFormatter={fmt} minTickGap={40} fontSize={11} />
            <YAxis yAxisId="c" domain={[22, 35]} fontSize={11} unit="°" />
            <YAxis yAxisId="rh" orientation="right" domain={[40, 100]} fontSize={11} unit="%" />
            <ReferenceArea yAxisId="c" y1={25} y2={32} fill="#2f9e44" fillOpacity={0.07} />
            <Tooltip labelFormatter={(t) => `${fmtDay(t)} ${fmtHour(t)}`}
              formatter={(v, n) => [n === 'Humidity' ? `${v}%` : `${Number(v).toFixed(1)} °C`, n]} />
            <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
            <Line yAxisId="c" dataKey="air_c" name="Air" stroke="#e8590c" dot={false} strokeWidth={1.8} isAnimationActive={false} />
            <Line yAxisId="c" dataKey="water_c" name="Water" stroke="#1971c2" dot={false} strokeWidth={1.8} isAnimationActive={false} />
            <Line yAxisId="rh" dataKey="rh" name="Humidity" stroke="#868e96" dot={false} strokeDasharray="4 3" strokeWidth={1.2} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Paper>
  );
}

function EggChart({ history }) {
  const data = history.map((h) => ({ ...h, day: fmtDay(h.ts) }));
  const max = Math.max(60, ...data.map((d) => d.count)) * 1.1;
  return (
    <Paper withBorder p="md">
      <Title order={5}>Egg checks</Title>
      <Text size="xs" c="dimmed" mb="xs">Bar colour is the risk level after that check. Bands mark the level thresholds (average of the last two checks).</Text>
      <div style={{ height: 280 }}>
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e9ecef" vertical={false} />
            <ReferenceArea y1={10} y2={50} fill={LEVEL_COLORS[2]} fillOpacity={0.07} />
            <ReferenceArea y1={50} y2={max} fill={LEVEL_COLORS[3]} fillOpacity={0.07} />
            <ReferenceLine y={10} stroke={LEVEL_COLORS[2]} strokeDasharray="4 3" label={{ value: 'Elevated 10', position: 'insideTopLeft', fontSize: 11, fill: '#868e96' }} />
            <ReferenceLine y={50} stroke={LEVEL_COLORS[3]} strokeDasharray="4 3" label={{ value: 'High 50', position: 'insideTopLeft', fontSize: 11, fill: '#868e96' }} />
            <XAxis dataKey="day" fontSize={11} />
            <YAxis domain={[0, Math.ceil(max)]} fontSize={11} allowDecimals={false} />
            <Tooltip formatter={(v, n, p) => [`${v} eggs (level ${levelLabel(p.payload.level)})`, 'Check']} />
            <Bar dataKey="count" radius={[3, 3, 0, 0]} isAnimationActive={false}>
              {data.map((d) => <Cell key={d.ts} fill={levelColor(d.level)} />)}
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Paper>
  );
}

function DailyRangeChart({ daily }) {
  // Leave out a day with fewer than half its reports (usually today, still in progress)
  const data = daily.filter((d) => d.reports >= 48).map((d) => ({ day: d.day, range: [d.air_min, d.air_max], avg: d.air_avg, water: d.water_avg }));
  return (
    <Paper withBorder p="md">
      <Title order={5}>Daily air temperature (30 days)</Title>
      <Text size="xs" c="dimmed" mb="xs">Band: daily minimum to maximum. Lines: daily average air and water temperature.</Text>
      <div style={{ height: 220 }}>
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 6, right: 8, left: -8, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e9ecef" />
            <XAxis dataKey="day" tickFormatter={(d) => fmtDay(`${d}T12:00:00+08:00`)} minTickGap={30} fontSize={11} />
            <YAxis domain={[22, 35]} fontSize={11} unit="°" />
            <Tooltip labelFormatter={(d) => fmtDay(`${d}T12:00:00+08:00`)}
              formatter={(v, n) => [Array.isArray(v) ? `${v[0]} to ${v[1]} °C` : `${Number(v).toFixed(1)} °C`, n]} />
            <Area dataKey="range" name="Min to max" stroke="none" fill="#e8590c" fillOpacity={0.18} isAnimationActive={false} />
            <Line dataKey="avg" name="Air average" stroke="#e8590c" dot={false} strokeWidth={1.8} isAnimationActive={false} />
            <Line dataKey="water" name="Water average" stroke="#1971c2" dot={false} strokeWidth={1.8} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Paper>
  );
}

function EggForm({ trapId, onSaved }) {
  const [count, setCount] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/traps/${encodeURIComponent(trapId)}/egg-counts`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: Number(count), note: note || undefined }),
      });
      setMsg({ ok: true, text: 'Saved. The risk level has been recalculated.' });
      setCount(''); setNote('');
      onSaved();
    } catch (err) {
      setMsg({ ok: false, text: `Not saved: ${err.message}` });
    }
  };
  return (
    <form onSubmit={submit}>
      <Stack gap="xs">
        <NumberInput label="Eggs counted" min={0} max={100000} allowDecimal={false} allowNegative={false} required value={count} onChange={setCount} />
        <TextInput label="Note" placeholder="optional" maxLength={200} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        <Button type="submit" disabled={count === ''}>Save count</Button>
        {msg && <Text size="sm" c={msg.ok ? 'teal' : 'red'}>{msg.text}</Text>}
      </Stack>
    </form>
  );
}

export default function TrapDetail({ trapId, overview, onBack }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => {
    api(`/api/traps/${encodeURIComponent(trapId)}`).then((x) => { setD(x); setError(null); }).catch((e) => setError(e.message));
  }, [trapId]);
  useEffect(() => { setD(null); load(); }, [load]);
  const summary = useMemo(() => overview.traps.find((t) => t.trap_id === trapId), [overview, trapId]);

  if (error) return <Alert color="red" title="Could not load this trap">{error} <Button variant="subtle" onClick={onBack}>Back</Button></Alert>;
  if (!d) return <Center h={400}><Loader /></Center>;

  const lvl = d.level?.level ?? null;
  const a = d.analysis;
  const l = d.latest;
  const lastCheck = d.egg_checks[d.egg_checks.length - 1];
  const prevCheck = d.egg_checks[d.egg_checks.length - 2];

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Group gap="sm">
          <Button variant="default" leftSection={<IconArrowLeft size={16} />} onClick={onBack}>All traps</Button>
          <Title order={2}>{d.trap.name}</Title>
          <Badge variant="outline" color="gray">{d.trap.is_real ? 'Real trap' : 'Simulated trap'}</Badge>
          <Badge variant="outline" color="gray">Cell {d.trap.cell_id}</Badge>
        </Group>
        <Badge size="xl" style={{ background: levelColor(lvl) }}>Level {levelLabel(lvl)}</Badge>
      </Group>

      <Grid gutter="md">
        <Grid.Col span={{ base: 12, md: 8 }}>
          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="md">
            <Big label="Risk level" value={levelLabel(lvl)} color={levelColor(lvl)}
              sub={d.level ? `${d.level.avg} eggs, average of last 2 checks` : 'no egg checks yet'} />
            <Big label="Eggs at last check" value={lastCheck ? lastCheck.count : '-'}
              sub={lastCheck ? `${fmtDay(lastCheck.ts)}${prevCheck ? `, previous ${prevCheck.count}` : ''}` : ''} />
            <Big label="Water temperature" value={l ? `${Number(l.water_c).toFixed(1)} °C` : '-'} sub={`zone 7-day average ${Number(a.zone_avg_water_7d).toFixed(1)} °C`} />
            <Big label="Device" value={d.online ? 'Online' : 'Offline'} color={d.online ? 'teal' : 'red'}
              sub={`last report ${ago(l && l.ts)}`} />
          </SimpleGrid>
          <SimpleGrid cols={{ base: 2, sm: 5 }} spacing="sm" mt="md">
            <Small label="Air temperature" value={l ? `${l.air_c} °C` : '-'} sub={`zone avg ${a.zone_avg_air_7d} °C`} />
            <Small label="Humidity" value={l ? `${l.rh} %` : '-'} sub="DHT11" />
            <Small label="Favourable hours/day" value={a.favourable_h_avg_7d ?? '-'} sub="7-day average" />
            <Small label="Water degree-days" value={a.degree_days_30d} sub={`30 days, base ${a.degree_day_base_c} °C`} />
            <Small label="Reports in 24 h" value={`${Math.round(a.completeness_24h * 100)} %`} sub={`signal ${l ? l.rssi : '-'} dBm`} />
          </SimpleGrid>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 4 }}>
          <MiniMap trap={d.trap} zone={overview.zone.geometry} level={lvl} />
        </Grid.Col>
      </Grid>

      <Grid gutter="md">
        <Grid.Col span={{ base: 12, lg: 6 }}><EggChart history={d.risk_history} /></Grid.Col>
        <Grid.Col span={{ base: 12, lg: 6 }}><ClimateChart trapId={trapId} /></Grid.Col>
      </Grid>

      <Grid gutter="md">
        <Grid.Col span={{ base: 12, lg: 6 }}><DailyRangeChart daily={d.daily} /></Grid.Col>
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Paper withBorder p="md" h="100%">
            <Grid>
              <Grid.Col span={{ base: 12, sm: 6 }}>
                <Title order={5} mb="xs">Why this level</Title>
                {d.level
                  ? <List size="sm" spacing={4}>{d.level.reasons.map((r) => <List.Item key={r}>{r}</List.Item>)}</List>
                  : <Text size="sm" c="dimmed">No egg checks yet.</Text>}
                {summary && summary.level_week_ago != null && (
                  <Text size="sm" mt="sm" c="dimmed">A week ago this trap was at level {levelLabel(summary.level_week_ago)}.</Text>
                )}
              </Grid.Col>
              <Grid.Col span={{ base: 12, sm: 6 }}>
                <Title order={5} mb={4}>Enter an egg count</Title>
                <Text size="xs" c="dimmed" mb="xs">Correct the photo counter or record a paddle check by hand.</Text>
                <EggForm trapId={trapId} onSaved={load} />
              </Grid.Col>
            </Grid>
          </Paper>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
