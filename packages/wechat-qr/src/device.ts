// `DeviceUtils.getDeviceID`: the SDK keeps `ug_device_id` in its preferences — a random UUID without
// dashes on devices that hand out no IMEI, Android 10 and later — made once and reused from then on.
// This package only makes the value; whoever needs it to survive a restart (the web console keeps it
// in its database) passes it back in.

import { randomBytes } from 'node:crypto';

/** `UUID.randomUUID().toString().replace("-", "")`: 32 lower-case hex characters. */
export function newDeviceId(): string {
  return randomBytes(16).toString('hex');
}

export interface DeviceIdOptions {
  /** Use this one; `ug_device_id` of a real installation, for instance. */
  deviceId?: string;
}

/** The `deviceID` the SDK would send: the explicit one, or a fresh id when none is given. */
export function resolveDeviceId(options: DeviceIdOptions): string {
  if (options.deviceId !== undefined && options.deviceId !== '') return options.deviceId;
  return newDeviceId();
}
