import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newDeviceId, resolveDeviceId } from '../src/device.ts';

test('an explicit id wins; an empty one counts as none; otherwise every call makes a new device', () => {
  assert.equal(resolveDeviceId({ deviceId: 'from-the-game' }), 'from-the-game');

  const generated = resolveDeviceId({});
  assert.match(generated, /^[0-9a-f]{32}$/);
  assert.notEqual(resolveDeviceId({}), generated, 'without a stored id there is no continuity');

  const fromEmpty = resolveDeviceId({ deviceId: '' });
  assert.match(fromEmpty, /^[0-9a-f]{32}$/, 'an empty id counts as none and a new one is made');
  assert.equal(newDeviceId().length, 32);
});
