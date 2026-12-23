import { useEffect, useState } from 'react';
import { Badge, Collapse, Group, Paper, ScrollArea, Stack, Switch, Table, Tabs, Text, UnstyledButton } from '@mantine/core';
import { IconBell, IconChevronDown, IconChevronRight, IconMapPin, IconTargetArrow, IconTopologyStar3 } from '@tabler/icons-react';
import { STATUS, ago, api, fmtDateTime, levelColor, levelLabel } from '../lib.js';

function AreasTab({ cells, onFocusCell }) {
  const [openEmpty, setOpenEmpty] = useState(false);
  const withTraps = cells.filter((c) => c.trap_count)
    .sort((a, b) => STATUS[b.status].rank - STATUS[a.status].rank || b.eggs_latest - a.eggs_latest);
  const empty = cells.filter((c) => !c.trap_count);
  const Row = ({ c }) => (
    <UnstyledButton className="clickable" onClick={() => onFocusCell(c.id)} p={6} style={{ borderRadius: 6 }}>
      <Group gap="sm" wrap="nowrap">
        <Badge w={104} style={{ background: STATUS[c.status].color }}>{STATUS[c.status].label}</Badge>
        <Text fw={600} w={36}>{c.id}</Text>
        <Text size="sm" c="dimmed">{c.trap_count} trap(s), {c.eggs_latest} eggs, advisor target {c.target_traps}</Text>
      </Group>
    </UnstyledButton>
  );
  return (
    <Stack gap={2}>
      {withTraps.map((c) => <Row key={c.id} c={c} />)}
      <UnstyledButton onClick={() => setOpenEmpty(!openEmpty)} p={6}>
        <Group gap={4}>
          {openEmpty ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          <Text size="sm" c="dimmed">{empty.length} areas without traps</Text>
        </Group>
      </UnstyledButton>
      <Collapse in={openEmpty}>
        <Stack gap={2}>{empty.map((c) => <Row key={c.id} c={c} />)}</Stack>
      </Collapse>
    </Stack>
  );
}

function TrapsTab({ traps, onOpenTrap }) {
  const rows = [...traps].sort((a, b) => (b.level ?? -1) - (a.level ?? -1) || (b.egg_avg ?? 0) - (a.egg_avg ?? 0));
  return (
    <Table highlightOnHover verticalSpacing={6} fz="sm">
      <Table.Thead>
        <Table.Tr><Table.Th>Trap</Table.Th><Table.Th>Level</Table.Th><Table.Th>Eggs</Table.Th><Table.Th>Last report</Table.Th></Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {rows.map((t) => (
          <Table.Tr key={t.trap_id} className="clickable" onClick={() => onOpenTrap(t.trap_id)}>
            <Table.Td>
              <Text fw={600} size="sm">{t.trap_id}</Text>
              {t.is_real && <Badge size="xs" variant="outline">real</Badge>}
            </Table.Td>
            <Table.Td><Badge style={{ background: levelColor(t.level) }}>{levelLabel(t.level)}</Badge></Table.Td>
            <Table.Td>{t.last_eggs ?? '-'}</Table.Td>
            <Table.Td>
              <Badge size="xs" color={t.online ? 'teal' : 'red'} variant="light">{t.online ? 'online' : 'offline'}</Badge>
              <Text size="xs" c="dimmed">{ago(t.last_report)}</Text>
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

function AlertsTab() {
  const [alerts, setAlerts] = useState(null);
  useEffect(() => { api('/api/alerts').then(setAlerts).catch(() => setAlerts([])); }, []);
  if (!alerts) return null;
  if (!alerts.length) {
    return <Text size="sm" c="dimmed" p="sm">No alerts yet. Telegram alerts are the next feature to be built.</Text>;
  }
  return (
    <Stack gap="xs">
      {alerts.map((a) => (
        <Paper key={a.id} withBorder p="xs">
          <Group justify="space-between">
            <Badge style={{ background: levelColor(a.level) }}>{a.kind}</Badge>
            <Text size="xs" c="dimmed">{fmtDateTime(a.created_at)}</Text>
          </Group>
          <Text size="sm" mt={4}>{a.message}</Text>
          <Text size="xs" c="dimmed">{a.sent_at ? `Sent ${fmtDateTime(a.sent_at)}` : 'Not sent'}</Text>
        </Paper>
      ))}
    </Stack>
  );
}

function AdvisorTab({ suggestions, showAdvisor, onToggleAdvisor }) {
  const adds = suggestions.filter((s) => s.kind === 'add');
  const removes = suggestions.filter((s) => s.kind === 'remove');
  return (
    <Stack gap="xs">
      <Switch label="Show suggestions on the map" checked={showAdvisor} onChange={(e) => onToggleAdvisor(e.currentTarget.checked)} />
      <Text size="sm" c="dimmed">Budget of 20 traps for Gelugor: {adds.length} to add, {removes.length} to remove. Based on simulated data.</Text>
      {[...adds, ...removes].map((s) => (
        <Paper key={s.id} withBorder p="xs">
          <Group gap="xs">
            <Badge color={s.kind === 'add' ? 'indigo' : 'gray'}>{s.kind === 'add' ? 'Add' : 'Remove'}</Badge>
            <Text fw={600} size="sm">{s.kind === 'add' ? s.cell_id : `${s.trap_id} in ${s.cell_id}`}</Text>
          </Group>
          <Text size="xs" c="dimmed" mt={4}>{s.reason}</Text>
        </Paper>
      ))}
    </Stack>
  );
}

export default function SidePanel({ overview, onOpenTrap, onFocusCell, showAdvisor, onToggleAdvisor }) {
  return (
    <Paper withBorder p="sm">
      <Tabs defaultValue="areas">
        <Tabs.List grow>
          <Tabs.Tab value="areas" leftSection={<IconMapPin size={14} />}>Areas</Tabs.Tab>
          <Tabs.Tab value="traps" leftSection={<IconTargetArrow size={14} />}>Traps</Tabs.Tab>
          <Tabs.Tab value="alerts" leftSection={<IconBell size={14} />}>Alerts</Tabs.Tab>
          <Tabs.Tab value="advisor" leftSection={<IconTopologyStar3 size={14} />}>Advisor</Tabs.Tab>
        </Tabs.List>
        <ScrollArea h={600} mt="sm" type="auto" offsetScrollbars>
          <Tabs.Panel value="areas"><AreasTab cells={overview.cells} onFocusCell={onFocusCell} /></Tabs.Panel>
          <Tabs.Panel value="traps"><TrapsTab traps={overview.traps} onOpenTrap={onOpenTrap} /></Tabs.Panel>
          <Tabs.Panel value="alerts"><AlertsTab /></Tabs.Panel>
          <Tabs.Panel value="advisor">
            <AdvisorTab suggestions={overview.suggestions} showAdvisor={showAdvisor} onToggleAdvisor={onToggleAdvisor} />
          </Tabs.Panel>
        </ScrollArea>
      </Tabs>
    </Paper>
  );
}
