// 日志器中的协议流量，格式与游戏自己的 `[上行]` / `[下行]` 行一致
// （`NetRequest.toStringWithoutColor` 和 `NetResponse.toStringWithoutColor`）。

import { describeFailure, isOk, ProtocolError, type ProtocolClient, type ResponseEvent } from '@ltzj/protocol';
import type { Logger } from './types.ts';

export interface TrafficLogOptions {
  /** 请求和响应体在 JSON 不超过该字符数时完整附带；超过时只附带头部。默认 4096，0 表示不限制。 */
  maxBodyChars?: number;
}

const toHex = (bytes: Uint8Array, count: number): string =>
  Buffer.from(bytes.subarray(0, count)).toString('hex').match(/.{2}/g)?.join(' ') ?? '';

/** 如何称呼响应：id 匹配时使用请求自身的下行命令，否则使用该下行 id 对应的命令，再否则使用 `error reply`。 */
function downName(client: ProtocolClient, event: ResponseEvent): string {
  const id = event.response.head.cmdId;
  if (event.request.cmd.downId === id && event.request.cmd.down) return event.request.cmd.down;
  const match = client.catalog.commands.find((c) => c.downId === id);
  return match?.down ?? (isOk(event.response) ? `cmd ${id}` : 'error reply');
}

function bodyOf(text: string, maxBodyChars: number): Record<string, unknown> {
  if (maxBodyChars > 0 && text.length > maxBodyChars)
    return { bodyHead: text.slice(0, maxBodyChars), bodyChars: text.length };
  try {
    return { body: JSON.parse(text) as Record<string, unknown> };
  } catch {
    return { bodyText: text };
  }
}

/**
 * 记录每个请求（`debug`）、每个已解密的响应（`debug`，服务器报告失败时为 `error`）
 * 以及每个没有可用响应的请求（`error`）。返回取消订阅的函数。
 * 请求体和响应体会经过日志器的脱敏器，因此 `sid`、`token` 等会被掩码。
 */
export function logTraffic(client: ProtocolClient, logger: Logger, options: TrafficLogOptions = {}): () => void {
  const maxBodyChars = options.maxBodyChars ?? 4096;
  const log = logger.child('net');
  const offRequest = client.on('request', (request) => {
    const title = `[上行] ${request.cmd.name}(${request.cmd.id}) ${request.channel} seq ${request.seq}`;
    log.debug(`${title} ${request.plain.length} B plain → ${request.cipher.length} B ${request.encrypt}()`, {
      event: 'request',
      data: {
        cmd: request.cmd.name,
        cmdId: request.cmd.id,
        channel: request.channel,
        seq: request.seq,
        url: request.url,
        plainBytes: request.plain.length,
        cipherBytes: request.cipher.length,
        ...bodyOf(request.json, maxBodyChars),
      },
    });
    log.trace(`${title} cipher head ${toHex(request.cipher, 16)}`, {
      event: 'request.cipher',
      data: { cipherHead: toHex(request.cipher, 16) },
    });
  });
  const offResponse = client.on('response', (event) => {
    const response = event.response;
    const name = downName(client, event);
    const fields = {
      event: 'response',
      durationMs: event.durationMs,
      data: {
        cmd: event.request.cmd.name,
        down: name,
        cmdId: response.head.cmdId,
        status: event.status,
        responseBytes: event.bytes.length,
        ...bodyOf(event.text, maxBodyChars),
      },
    };
    if (isOk(response)) {
      log.debug(`[下行] ${name}(${response.head.cmdId}) ok`, fields);
    } else {
      const failure = describeFailure(new ProtocolError(response, client.catalog.constants.errorCodes));
      log.error(`[下行] ${name}(${response.head.cmdId}) FAILED ${failure}`, { ...fields, event: 'response.failed' });
    }
  });
  const offError = client.on('error', (event) => {
    log.error(
      `[下行] ${event.request.cmd.name}(${event.request.cmd.id}) no response: ${describeFailure(event.error)}`,
      {
        event: 'error',
        durationMs: event.durationMs,
        data: {
          cmd: event.request.cmd.name,
          channel: event.request.channel,
          seq: event.request.seq,
          status: event.status,
          responseBytes: event.bytes?.length,
        },
      },
    );
  });
  return () => {
    offRequest();
    offResponse();
    offError();
  };
}
