import { Badge, Group, Paper, SimpleGrid, Text } from '@mantine/core';
import { IconArrowDownRight, IconArrowUpRight, IconMinus } from '@tabler/icons-react';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { LEVEL_COLORS, LEVEL_NAMES, deltaText } from '../lib.js';

// For risk counts, "up" is bad, so it is shown in red.
function Delta({ delta }) {
  if (!delta) return null;
  const Icon = delta.dir > 0 ? IconArrowUpRight : delta.dir < 0 ? IconArrowDownRight : IconMinus;
  const color = delta.dir > 0 ? 'red' : delta.dir < 0 ? 'teal' : 'dimmed';
  return (
    <Group gap={2} wrap="nowrap">
      <Icon size={14} color={`var(--mantine-color-${color === 'dimmed' ? 'gray-6' : `${color}-7`})`} />
      <Text size="xs" c={color}>{delta.text}</Text>
    </Group>
  );
}

function Stat({ label, value, sub, delta, spark, highlight }) {
  return (
    <Paper withBorder p="sm" style={highlight ? { borderColor: LEVEL_COLORS[3], background: '#fff5f5' } : undefined}>
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>{label}</Text>
      <Group justify="space-between" align="flex-end" wrap="nowrap" gap="xs">
        <div>
          <Text fz={28} fw={700} lh={1.2}>{value}</Text>
          {sub && <Text size="xs" c="dimmed">{sub}</Text>}
          <Delta delta={delta} />
        </div>
        {spark}
      </Group>
    </Paper>
  );
}

export default function StatCards({ overview, history }) {
  const s = overview.summary;
  // Number of traps at level 2 or higher on each of the last 30 days
  const series = history.days.map((day, k) => ({
    day, n: Object.values(history.traps).filter((lv) => lv[k] != null && lv[k] >= 2).length,
  }));
  const spark = (
    <div style={{ width: 110, height: 44 }}>
      <ResponsiveContainer>
        <AreaChart data={series} margin={{ top: 4, bottom: 0, left: 0, right: 0 }}>
          <Area type="monotone" dataKey="n" stroke={LEVEL_COLORS[2]} fill={LEVEL_COLORS[2]} fillOpacity={0.25} strokeWidth={2} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
  const eggChange = s.eggs_prev_total ? Math.round(((s.eggs_latest_total - s.eggs_prev_total) / s.eggs_prev_total) * 100) : null;

  return (
    <SimpleGrid cols={{ base: 1, xs: 2, md: 5 }} spacing="md" mb="md">
      <Stat label="Traps at level 2 or higher" value={s.at_risk} sub={`of ${s.traps} traps`} delta={deltaText(s.at_risk, s.at_risk_week_ago)} spark={spark} />
      <Stat label="High-alert areas" value={s.high_alert_cells} highlight={s.high_alert_cells > 0}
        sub={`of ${overview.cells.filter((c) => c.trap_count).length} areas with traps`}
        delta={deltaText(s.high_alert_cells, s.high_alert_cells_week_ago)} />
      <Paper withBorder p="sm">
        <Text size="xs" c="dimmed" tt="uppercase" fw={600}>Risk levels now</Text>
        <Group gap={6} mt={8}>
          {s.level_counts.map((n, i) => (
            <Badge key={i} size="lg" style={{ background: LEVEL_COLORS[i] }}>{LEVEL_NAMES[i]} {n}</Badge>
          ))}
        </Group>
      </Paper>
      <Stat label="Eggs at latest checks" value={s.eggs_latest_total}
        sub={eggChange == null ? 'sum over all traps' : `${eggChange >= 0 ? '+' : ''}${eggChange}% against the previous checks`} />
      <Stat label="Traps online" value={`${s.online}/${s.traps}`}
        sub={s.offline ? `${s.offline} offline` : 'all reporting'} />
    </SimpleGrid>
  );
}
