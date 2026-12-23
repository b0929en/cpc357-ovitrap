import { useCallback, useEffect, useState } from 'react';
import { Alert, AppShell, Anchor, Badge, Center, Container, Grid, Group, Loader, Text, Title } from '@mantine/core';
import { api, fmtDateTime } from './lib.js';
import Headline from './components/Headline.jsx';
import StatCards from './components/StatCards.jsx';
import RegionMap from './components/RegionMap.jsx';
import ReplayBar from './components/ReplayBar.jsx';
import SidePanel from './components/SidePanel.jsx';
import TrapDetail from './components/TrapDetail.jsx';

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  const m = hash.match(/^#\/trap\/([\w-]+)$/);
  return m ? m[1] : null;
}

const openTrap = (id) => { window.location.hash = `#/trap/${id}`; };

export default function App() {
  const trapId = useHashRoute();
  const [overview, setOverview] = useState(null);
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(null);
  const [dayIndex, setDayIndex] = useState(null);     // null = live, otherwise a day in the replay
  const [showCells, setShowCells] = useState(true);
  const [showAdvisor, setShowAdvisor] = useState(false);
  const [focusCell, setFocusCell] = useState(null);

  const load = useCallback(async () => {
    try {
      const [o, h] = await Promise.all([api('/api/overview'), api('/api/history?days=30')]);
      setOverview(o);
      setHistory(h);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <AppShell header={{ height: 56 }} padding="md">
      <AppShell.Header style={{ background: '#16213e', borderBottom: 'none' }}>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Anchor href="#/" underline="never" c="white"><Title order={4}>Smart Ovitrap</Title></Anchor>
            <Text c="gray.4" size="sm" visibleFrom="xs">Gelugor, Penang</Text>
            {trapId && <Text c="gray.4" size="sm">/ {trapId}</Text>}
          </Group>
          <Group gap="xs" wrap="nowrap">
            {overview?.summary.simulated_traps > 0 && <Badge color="yellow" variant="light">Demo data</Badge>}
            {overview && <Text c="gray.4" size="xs" visibleFrom="sm">Updated {fmtDateTime(overview.generated_at)}</Text>}
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Main>
        <Container size={1500} px={0}>
          {error && <Alert color="red" mb="md" title="Could not load data">{error}. Is the backend running on port 3000?</Alert>}
          {!overview || !history ? (
            !error && <Center h={400}><Loader /></Center>
          ) : trapId ? (
            <TrapDetail trapId={trapId} overview={overview} onBack={() => { window.location.hash = '#/'; }} />
          ) : (
            <>
              <Headline overview={overview} onOpenTrap={openTrap} />
              <StatCards overview={overview} history={history} />
              <Grid gutter="md">
                <Grid.Col span={{ base: 12, lg: 8 }}>
                  <RegionMap
                    overview={overview} history={history} dayIndex={dayIndex}
                    showCells={showCells} showAdvisor={showAdvisor}
                    onToggleCells={setShowCells} onToggleAdvisor={setShowAdvisor}
                    focusCell={focusCell} onOpenTrap={openTrap}
                  />
                  <ReplayBar history={history} dayIndex={dayIndex} onChange={setDayIndex} />
                </Grid.Col>
                <Grid.Col span={{ base: 12, lg: 4 }}>
                  <SidePanel
                    overview={overview} onOpenTrap={openTrap} onFocusCell={setFocusCell}
                    showAdvisor={showAdvisor} onToggleAdvisor={setShowAdvisor}
                  />
                </Grid.Col>
              </Grid>
            </>
          )}
          <Text ta="center" c="dimmed" size="xs" mt="lg">
            Map data &copy; <Anchor href="https://www.openstreetmap.org/copyright" size="xs">OpenStreetMap contributors</Anchor> (ODbL). Gelugor boundary from OpenStreetMap relation 11203703.
          </Text>
        </Container>
      </AppShell.Main>
    </AppShell>
  );
}
