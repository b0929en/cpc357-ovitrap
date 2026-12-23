import { Button, Group, Paper, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconAlertTriangle, IconCircleCheck, IconEye } from '@tabler/icons-react';
import { STATUS, levelLabel } from '../lib.js';

/** One-sentence summary of the zone: what is wrong, where, and which trap drives it. */
export default function Headline({ overview, onOpenTrap }) {
  const { zone, summary, traps, cells } = overview;
  const st = STATUS[zone.status] || STATUS.none;
  const driver = [...traps]
    .filter((t) => t.level != null)
    .sort((a, b) => b.level - a.level || (b.egg_avg ?? 0) - (a.egg_avg ?? 0))[0];
  const hotCells = cells.filter((c) => c.status === 'high_alert').map((c) => c.id);

  const parts = [];
  if (hotCells.length) parts.push(`${hotCells.length} area${hotCells.length > 1 ? 's' : ''} at high alert (${hotCells.join(', ')}).`);
  if (driver && driver.level >= 1) {
    const change = driver.eggs_prev != null ? `, ${driver.last_eggs >= driver.eggs_prev ? 'up' : 'down'} from ${driver.eggs_prev}` : '';
    parts.push(`Highest: ${driver.trap_id}, level ${levelLabel(driver.level)}, ${driver.last_eggs} eggs at its last check${change}.`);
  }
  const d = summary.at_risk - summary.at_risk_week_ago;
  parts.push(`${summary.at_risk} trap${summary.at_risk === 1 ? '' : 's'} at level 2 or higher` +
    (d === 0 ? ', the same as a week ago.' : `, ${d > 0 ? 'up' : 'down'} from ${summary.at_risk_week_ago} a week ago.`));

  const Icon = zone.status === 'high_alert' || zone.status === 'elevated' ? IconAlertTriangle : zone.status === 'watch' ? IconEye : IconCircleCheck;

  return (
    <Paper withBorder p="md" mb="md" style={{ borderLeft: `6px solid ${st.color}` }}>
      <Group justify="space-between" wrap="nowrap" align="center">
        <Group wrap="nowrap" align="flex-start">
          <ThemeIcon size={44} radius="xl" style={{ background: st.color }}><Icon size={26} /></ThemeIcon>
          <Stack gap={2}>
            <Title order={3}>Gelugor: {st.label}</Title>
            <Text c="dimmed">{parts.join(' ')}</Text>
          </Stack>
        </Group>
        {driver && driver.level >= 2 && (
          <Button color="red" onClick={() => onOpenTrap(driver.trap_id)} style={{ flexShrink: 0 }}>
            Open {driver.trap_id}
          </Button>
        )}
      </Group>
    </Paper>
  );
}
