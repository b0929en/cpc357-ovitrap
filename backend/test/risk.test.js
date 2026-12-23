const test = require('node:test');
const assert = require('node:assert');
const { levelAt, groupStatus, currentLevel } = require('../src/risk');

const now = new Date('2026-12-24T00:00:00Z');
const mk = (counts) => counts.map((count, i) => ({ ts: new Date(now - (counts.length - 1 - i) * 2 * 864e5).toISOString(), count }));

test('no eggs is level 0', () => {
  assert.strictEqual(currentLevel(mk([0, 0, 0]), now).level, 0);
});
test('a few eggs is level 1', () => {
  assert.strictEqual(currentLevel(mk([2, 4]), now).level, 1);
});
test('10 to 49 eggs is level 2', () => {
  assert.strictEqual(currentLevel(mk([12, 18]), now).level, 2);
});
test('50 or more eggs is level 3', () => {
  assert.strictEqual(currentLevel(mk([40, 70]), now).level, 3);
});
test('a steep rise from a moderate count is level 3', () => {
  // average of last two = 33, average of the two before = 12 (ratio 2.75, above 1.5, and above 20)
  assert.strictEqual(currentLevel(mk([10, 14, 28, 38]), now).level, 3);
});
test('a slow rise stays level 2', () => {
  assert.strictEqual(currentLevel(mk([20, 22, 24, 26]), now).level, 2);
});
test('an old last check is noted in the reasons', () => {
  const old = [{ ts: '2026-12-01T00:00:00Z', count: 5 }];
  assert.ok(currentLevel(old, now).reasons.some((r) => r.includes('No egg check')));
});
test('group status: one level 3 trap is high alert', () => {
  assert.strictEqual(groupStatus([0, 3, 0]).status, 'high_alert');
});
test('group status: two level 2 traps are high alert, one is elevated', () => {
  assert.strictEqual(groupStatus([2, 2]).status, 'high_alert');
  assert.strictEqual(groupStatus([2, 1]).status, 'elevated');
});
test('group status: empty group', () => {
  assert.strictEqual(groupStatus([]).status, 'none');
  assert.strictEqual(groupStatus([null]).status, 'none');
});
test('levelAt gives a level for every check', () => {
  const c = mk([0, 3, 20, 60]);
  assert.deepStrictEqual([0, 1, 2, 3].map((i) => levelAt(c, i, now).level), [0, 1, 2, 3]);
});
