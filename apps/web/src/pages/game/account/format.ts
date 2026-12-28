// Formatting shared by the account detail modules.

export const fmt = (value: number): string => value.toLocaleString('zh-CN');

export const time = (ms: number | undefined): string => (ms === undefined ? '—' : new Date(ms).toLocaleString());

const pad = (value: number): string => String(value).padStart(2, '0');

/** A span of time as the game's countdowns read: `HH:MM:SS`, days in front when there are any. */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(seconds / 86_400);
  const clock = `${pad(Math.floor((seconds % 86_400) / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
  return days > 0 ? `${days}天 ${clock}` : clock;
}
