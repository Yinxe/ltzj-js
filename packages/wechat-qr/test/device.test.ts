import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadDeviceId, newDeviceId, resolveDeviceId } from '../src/device.ts';

test('an explicit id wins; a file keeps one; otherwise every run is a new device', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ltzj-qr-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'device-id');

  // an explicit id is taken as it is, and nothing is written
  assert.equal(resolveDeviceId({ deviceId: 'from-the-game', deviceIdFile: file }), 'from-the-game');
  assert.throws(() => statSync(file));

  // the first run makes one and keeps it (mode 0600); later runs send the same
  const first = resolveDeviceId({ deviceIdFile: file });
  assert.match(first, /^[0-9a-f]{32}$/);
  assert.equal(readFileSync(file, 'utf8'), `${first}\n`);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(resolveDeviceId({ deviceIdFile: file }), first);
  assert.equal(loadDeviceId(file), first);

  // an empty id counts as none
  assert.equal(resolveDeviceId({ deviceId: '', deviceIdFile: file }), first);

  // without a file there is no continuity
  assert.notEqual(resolveDeviceId({}), resolveDeviceId({}));
  assert.equal(newDeviceId().length, 32);
});
