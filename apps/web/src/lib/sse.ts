// 将服务器事件流封装为一个 hook：订阅管理员的流 `/api/events` 或
// 已登录用户自己的游戏流 `/api/game/events`，将每个事件转发给回调，
// 并报告连接是否正常。EventSource 会自动重连，重连时会获取
// 错过的事件（Last-Event-ID）。

import { useEffect, useRef, useState } from 'react';
import type { ServerEvent } from '@shared/schemas';

export type StreamStatus = 'connecting' | 'open' | 'closed';

/** `admin`：完整的服务器流（仅管理员）；`game`：此用户自己的账号事件。 */
export type EventScope = 'admin' | 'game';

const STREAM_PATHS: Record<EventScope, string> = {
  admin: '/api/events',
  game: '/api/game/events',
};

/** 服务器目前发布的事件类型；新增类型要加在这里，页面才能收到。 */
const KINDS: readonly string[] = ['request', 'echo', 'qr', 'account', 'game-log', 'relogin-added', 'quick-claim'];

export function useServerEvents(onEvent: (event: ServerEvent) => void, scope: EventScope = 'game'): StreamStatus {
  const [status, setStatus] = useState<StreamStatus>('connecting');
  const deliver = useRef(onEvent);
  useEffect(() => {
    deliver.current = onEvent;
  });

  useEffect(() => {
    const source = new EventSource(STREAM_PATHS[scope]);
    const forward = (message: MessageEvent): void => {
      try {
        deliver.current(JSON.parse(message.data) as ServerEvent);
      } catch {
        // 一个格式错误的事件不值得让页面崩溃
      }
    };
    source.onopen = () => setStatus('open');
    source.onerror = () => setStatus(source.readyState === EventSource.CLOSED ? 'closed' : 'connecting');
    source.addEventListener('ready', () => setStatus('open'));
    for (const kind of KINDS) source.addEventListener(kind, forward);
    return () => {
      for (const kind of KINDS) source.removeEventListener(kind, forward);
      source.close();
    };
  }, [scope]);

  return status;
}
