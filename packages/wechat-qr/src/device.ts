// `DeviceUtils.getDeviceID`: the SDK keeps `ug_device_id` in its preferences — a random UUID without
// dashes on devices that hand out no IMEI, Android 10 and later — made once and reused from then on.

import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

export const DEVICE_ID_FILE = '.ltzj-device-id';

/** `UUID.randomUUID().toString().replace("-", "")`: 32 lower-case hex characters. */
export function newDeviceId(): string {
  return randomBytes(16).toString('hex');
}

/** The id in `file`, or a new one written there (mode 0600). */
export function loadDeviceId(file: string): string {
  let saved = '';
  try {
    saved = readFileSync(file, 'utf8').trim();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  if (saved !== '') return saved;
  const id = newDeviceId();
  writeFileSync(file, `${id}\n`, { mode: 0o600 });
  return id;
}

export interface DeviceIdOptions {
  /** Use this one; `ug_device_id` of a real installation, for instance. */
  deviceId?: string;
  /** Keep a generated id in this file, so that the next run sends the same one. Default: none, a new id every run. */
  deviceIdFile?: string;
}

/** The `deviceID` the SDK would send. */
export function resolveDeviceId(options: DeviceIdOptions): string {
  if (options.deviceId !== undefined && options.deviceId !== '') return options.deviceId;
  return options.deviceIdFile === undefined ? newDeviceId() : loadDeviceId(options.deviceIdFile);
}
