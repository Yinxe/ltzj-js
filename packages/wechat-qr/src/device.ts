// `DeviceUtils.getDeviceID`：SDK 在自己的 preferences 中保存 `ug_device_id`——在不提供 IMEI 的设备
// （Android 10 及更高版本）上是不带破折号的随机 UUID——生成一次后便一直复用。
// 本包只负责生成这个值；需要让它在重启后仍然存在的一方（web 控制台把它保存在
// 数据库中）再把它传回来。

import { randomBytes } from 'node:crypto';

/** `UUID.randomUUID().toString().replace("-", "")`：32 个小写十六进制字符。 */
export function newDeviceId(): string {
  return randomBytes(16).toString('hex');
}

export interface DeviceIdOptions {
  /** 使用这个值；例如真实安装中的 `ug_device_id`。 */
  deviceId?: string;
}

/** SDK 会发送的 `deviceID`：显式给出的那个，或未给出时新生成的 id。 */
export function resolveDeviceId(options: DeviceIdOptions): string {
  if (options.deviceId !== undefined && options.deviceId !== '') return options.deviceId;
  return newDeviceId();
}
