const test = require('node:test');
const assert = require('node:assert');
const { planAlerts } = require('../src/alerts');

const trap = (id, level, online = true, cell = 'G15', eggs = 0) =>
  ({ trap_id: id, name: `Gelugor ${id}`, cell_id: cell, level, online, last_eggs: eggs, prev_eggs: 1, last_ts: '2026-12-24T00:00:00Z' });
const state = (traps, cells = []) => ({ traps, cells, zone: { status: 'low' } });
const prevOf = (traps, cells = {}) => ({ traps, cells });

test('first time a trap is seen: no alert', () => {
  assert.deepStrictEqual(planAlerts(state([trap('T10', 3)]), prevOf({}), []), []);
});

test('rise to level 2 or 3 alerts once', () => {
  const out = planAlerts(state([trap('T10', 3, true, 'G15', 60)]), prevOf({ T10: { level: 1, online: true } }), []);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].kind, 'trap');
  assert.strictEqual(out[0].level, 3);
  assert.match(out[0].message, /level 3 High/);
  assert.match(out[0].message, /60 eggs/);
});

test('rise to level 1 does not alert', () => {
  assert.strictEqual(planAlerts(state([trap('T10', 1)]), prevOf({ T10: { level: 0, online: true } }), []).length, 0);
});

test('no level change: no alert', () => {
  assert.strictEqual(planAlerts(state([trap('T10', 3)]), prevOf({ T10: { level: 3, online: true } }), []).length, 0);
});

test('cooldown: same level again within the cooldown is not repeated', () => {
  const recent = [{ kind: 'trap', topic: 'level', trap_id: 'T10', level: 2 }];
  assert.strictEqual(planAlerts(state([trap('T10', 2)]), prevOf({ T10: { level: 1, online: true } }), recent).length, 0);
});

test('cooldown does not block a further rise', () => {
  const recent = [{ kind: 'trap', topic: 'level', trap_id: 'T10', level: 2 }];
  const out = planAlerts(state([trap('T10', 3)]), prevOf({ T10: { level: 2, online: true } }), recent);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].level, 3);
});

test('drop below level 2 sends an all-clear, but not twice in a row', () => {
  const p = prevOf({ T10: { level: 3, online: true } });
  const out = planAlerts(state([trap('T10', 1)]), p, []);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].kind, 'clear');
  const again = planAlerts(state([trap('T10', 1)]), p, [{ kind: 'clear', topic: 'level', trap_id: 'T10' }]);
  assert.strictEqual(again.length, 0);
});

test('offline and back online', () => {
  const off = planAlerts(state([trap('T14', 0, false)]), prevOf({ T14: { level: 0, online: true } }), []);
  assert.deepStrictEqual(off.map((a) => a.kind), ['offline']);
  const on = planAlerts(state([trap('T14', 0, true)]), prevOf({ T14: { level: 0, online: false } }), []);
  assert.deepStrictEqual(on.map((a) => [a.kind, a.topic]), [['clear', 'online']]);
});

test('area entering and leaving high alert', () => {
  const traps = [trap('T01', 3, true, 'G23')];
  const enter = planAlerts(state(traps, [{ id: 'G23', status: 'high_alert', traps: ['T01'] }]),
    prevOf({ T01: { level: 3, online: true } }, { G23: { status: 'elevated' } }), []);
  assert.deepStrictEqual(enter.map((a) => a.kind), ['cell']);
  assert.match(enter[0].message, /G23.*high alert.*T01 level 3/);
  const leave = planAlerts(state([trap('T01', 1, true, 'G23')], [{ id: 'G23', status: 'watch', traps: ['T01'] }]),
    prevOf({ T01: { level: 1, online: true } }, { G23: { status: 'high_alert' } }), []);
  assert.deepStrictEqual(leave.map((a) => [a.kind, a.topic]), [['clear', 'cell']]);
});
