// Offline replay of one Finney registration. Uses the dashboard's actual decision functions.
// The second snapshot includes all current permit holders plus the explicitly requested UID.
// Compare with: node --use-system-ca src/cli.mjs 19 --uid 173 --height 9795693
// Older blocks may need an archive provider. No wallet, subprocess or network is used here.
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessment, changes, comparisonQuery, cutoffBlocks, FINNEY_GENESIS, permitHistory } from '../public/diagnostics.mjs';

// Recorded 2026-12-24 UTC from OnFinality. The public Subtensor lite reader agreed on
// the hash, permit, registration, key, cutoff and last update at the same height.
// OnFinality reproduced the saved Dec 8 block. The lite reader had pruned its state.
const later = JSON.parse(await readFile(new URL('../public/permit-case.json', import.meta.url), 'utf8'));

test('Finney subnet 19, UID 173 kept its identity but lost the permit between these two snapshots', async () => {
  const baseline = JSON.parse(await readFile(new URL('../public/demo.json', import.meta.url), 'utf8'));
  // Exercise the form path too. A permit-only lookup silently loses the absent UID.
  const fields = { netuid: '19', uid: '', height: '9795693' };
  assert.equal(comparisonQuery(fields, baseline, 173).get('uid'), '173');
  assert.equal(comparisonQuery({ ...fields, height: '' }, baseline, 173).get('uid'), '173');
  assert.equal(comparisonQuery({ ...fields, uid: '0' }, baseline, 173).get('uid'), '0');
  assert.equal(comparisonQuery(fields, baseline, 0).get('uid'), '0');
  assert.equal(comparisonQuery({ ...fields, netuid: '23' }, baseline, 173).get('uid'), '');
  assert.equal(comparisonQuery(fields, undefined, 173).get('uid'), '');
  const result = permitHistory(baseline, later, 173);
  assert.equal(result.after.status, 'no-permit');
  assert.equal(result.before.status, 'cutoff-exceeded');
  const before = baseline.validators.find(row => row.uid === 173);
  const after = later.validators.find(row => row.uid === 173);
  const permits = s => s.validators.filter(row => row.permit).map(row => row.uid);
  assert.equal(permits(baseline).length, 14);
  assert.equal(permits(later).length, 14);
  assert.deepEqual(permits(later).filter(uid => !permits(baseline).includes(uid)), [87]);
  assert.deepEqual(permits(baseline).filter(uid => !permits(later).includes(uid)), [173]);
  for (const original of baseline.validators) {
    const next = later.validators.find(v => v.uid === original.uid);
    assert.equal(next.hotkey, original.hotkey);
    assert.equal(next.registeredAt, original.registeredAt);
  }
  const overdue = snapshot => snapshot.validators
    .filter(row => assessment(snapshot, row).status === 'cutoff-exceeded').map(row => row.uid);
  assert.deepEqual(overdue(baseline), [65, 173]);
  assert.ok(overdue(later).includes(65));
  assert.equal(baseline.anchor.height, 9675086);
  assert.equal(baseline.anchor.hash, '0x6303d1e4f4cfe53797d3d26e9e60b1ff2b45f1fadf5a86b198c06e8024263879');
  for (const s of [baseline, later]) {
    assert.equal(s.anchor.genesis, FINNEY_GENESIS);
    assert.equal(s.subnet.id, 19);
    assert.equal(s.subnet.cutoff, cutoffBlocks(s.subnet.tempo, s.subnet.factor));
    assert.equal(s.subnet.cutoff, 7200);
  }
  assert.equal(before.uid, after.uid);
  assert.equal(baseline.subnet.registeredAt, later.subnet.registeredAt);
  assert.equal(before.registeredAt, after.registeredAt);
  assert.equal(before.hotkey, after.hotkey);
  assert.equal(before.lastUpdate, after.lastUpdate);
  assert.equal(before.permit, true);
  assert.equal(after.permit, false);
  const first = assessment(baseline, before), second = assessment(later, after);
  assert.equal(first.age, 18114);
  assert.equal(second.age, 138721);
  assert.equal(first.status, 'cutoff-exceeded');
  assert.equal(second.status, 'no-permit');
  assert.ok(changes(baseline, later, 173).includes('Validator permit lost.'));
  // An age-only check stays positive twice and cannot distinguish the two cases.
  assert.ok(first.age > baseline.subnet.cutoff && second.age > later.subnet.cutoff);
  console.log('UID 173 | 9,675,086: past cutoff, permit held | 9,795,693: permit absent | same registration');
});

test('the replay refuses a recycled UID, a different subnet and a missing row', async () => {
  const baseline = JSON.parse(await readFile(new URL('../public/demo.json', import.meta.url), 'utf8'));
  const subject = s => s.validators.find(v => v.uid === 173);
  for (const mutate of [
    s => subject(s).registeredAt++,
    s => subject(s).hotkey = 'different registration',
    s => s.validators = s.validators.filter(v => v.uid !== 173),
    s => s.subnet.registeredAt++,
    s => s.subnet.id++,
    s => s.anchor.height = baseline.anchor.height,
    s => s.anchor.genesis = 'other network',
    s => subject(s).permit = true,
  ]) {
    const changed = structuredClone(later);
    mutate(changed);
    assert.throws(() => permitHistory(baseline, changed, 173));
  }
});
