
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { assessment, changes, cutoffBlocks, FINNEY_GENESIS, unsigned } from '../public/diagnostics.mjs';

const validator = { uid: 5, hotkey: 'example key', registeredAt: 800, permit: true, chainActive: true, lastUpdate: 900 };

function snapshot(height, row = validator) {
  return {
    anchor: { height, genesis: FINNEY_GENESIS },
    subnet: { id: 19, registeredAt: 100, cutoff: 100, commitReveal: false },
    validators: [row],
  };
}

test('uses the tempo-relative cutoff rounded down', () => {
  assert.equal(cutoffBlocks(360, 13889), 5000);
  assert.equal(cutoffBlocks(555, 1333), 739);
});

test('expires only after the final in-window block', () => {
  assert.equal(assessment(snapshot(1000), validator).status, 'within-cutoff');
  assert.equal(assessment(snapshot(1000), validator).remaining, 0);
  assert.equal(assessment(snapshot(1001), validator).status, 'cutoff-exceeded');
  assert.equal(assessment(snapshot(1001), validator).remaining, -1);
});

test('registration height alone does not prove a weight update', () => {
  const joined = { ...validator, lastUpdate: validator.registeredAt };
  assert.equal(assessment(snapshot(1000, joined), joined).status, 'awaiting-update');
  assert.equal(assessment(snapshot(1000, joined), joined).age, null);
});

test('an absent permit gets its own diagnostic', () => {
  const revoked = { ...validator, permit: false };
  assert.equal(assessment(snapshot(1005, revoked), revoked).status, 'no-permit');
  assert.deepEqual(changes(snapshot(1004), snapshot(1005, revoked), 5), [
    'Validator permit lost.', 'The diagnostic condition changed.',
  ]);
});

test('reused UID ends the identity comparison', () => {
  const replaced = { ...validator, hotkey: 'replacement key', registeredAt: 1005, lastUpdate: 1005 };
  assert.deepEqual(changes(snapshot(1004), snapshot(1005, replaced), 5), [
    'UID assignment changed. These observations belong to different registrations.',
  ]);
});

test('comparison needs an earlier block in the same subnet', () => {
  assert.throws(() => changes(snapshot(1005), snapshot(1005), 5), /earlier/);
  assert.throws(() => changes(snapshot(1006), snapshot(1005), 5), /earlier/);
  const otherSubnet = snapshot(1006);
  otherSubnet.subnet.id = 64;
  assert.throws(() => changes(snapshot(1005), otherSubnet, 5), /same subnet/);
});

test('public example contains actual mainnet classifications', async () => {
  const recorded = JSON.parse(await readFile(new URL('../public/demo.json', import.meta.url), 'utf8'));
  assert.equal(recorded.anchor.genesis, FINNEY_GENESIS);
  assert.match(recorded.anchor.hash, /^0x[a-f0-9]{64}$/);
  assert.equal(recorded.subnet.cutoff, cutoffBlocks(recorded.subnet.tempo, recorded.subnet.factor));
  const conditions = recorded.validators.map(row => assessment(recorded, row).status);
  assert.ok(conditions.includes('within-cutoff'));
  assert.ok(conditions.includes('cutoff-exceeded'));
});

test('subnet and UID input reject fractional or unsafe values', () => {
  assert.equal(unsigned('19', 'Subnet', 1, 65535), 19);
  assert.throws(() => unsigned('0', 'Subnet', 1, 65535), RangeError);
  assert.throws(() => unsigned('1.5', 'Subnet', 1, 65535), RangeError);
  assert.throws(() => unsigned('9007199254740993', 'Block', 1), RangeError);
});
