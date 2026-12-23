import { useEffect, useState } from 'react';
import { ActionIcon, Badge, Button, Group, Paper, Slider, Text, Tooltip } from '@mantine/core';
import { IconPlayerPause, IconPlayerPlay } from '@tabler/icons-react';
import { STATUS, fmtDayName } from '../lib.js';

/** Slider to replay the last 30 days on the map. dayIndex null means live. */
export default function ReplayBar({ history, dayIndex, onChange }) {
  const last = history.days.length - 1;
  const [playing, setPlaying] = useState(false);
  const value = dayIndex ?? last;

  useEffect(() => {
    if (!playing) return undefined;
    const t = setInterval(() => {
      const next = (dayIndex ?? -1) + 1;
      if (next >= last) { onChange(null); setPlaying(false); } else onChange(next);
    }, 650);
    return () => clearInterval(t);
  }, [playing, dayIndex, last, onChange]);

  const zone = STATUS[history.zone[value]] || STATUS.none;
  const marks = history.days.map((d, i) => ({ value: i, d })).filter((m) => (m.value % 7 === 0 && last - m.value >= 4) || m.value === last)
    .map((m) => ({ value: m.value, label: m.value === last ? 'Today' : fmtDayName(m.d).slice(4) }));

  return (
    <Paper withBorder p="sm" mt="sm">
      <Group wrap="nowrap" gap="md" align="center">
        <Tooltip label={playing ? 'Pause' : 'Play the last 30 days'}>
          <ActionIcon size="lg" variant="filled" onClick={() => { if (!playing && dayIndex == null) onChange(0); setPlaying(!playing); }}>
            {playing ? <IconPlayerPause size={18} /> : <IconPlayerPlay size={18} />}
          </ActionIcon>
        </Tooltip>
        <div style={{ flex: 1, paddingBottom: 18 }}>
          <Slider min={0} max={last} step={1} value={value} marks={marks} label={null}
            onChange={(v) => { setPlaying(false); onChange(v === last ? null : v); }} />
        </div>
        <div style={{ minWidth: 150, textAlign: 'right' }}>
          <Text size="sm" fw={600}>{dayIndex == null ? 'Live' : fmtDayName(history.days[value])}</Text>
          <Badge size="sm" style={{ background: zone.color }}>Gelugor: {zone.label}</Badge>
        </div>
        {dayIndex != null && <Button size="xs" variant="light" onClick={() => { setPlaying(false); onChange(null); }}>Back to live</Button>}
      </Group>
    </Paper>
  );
}
