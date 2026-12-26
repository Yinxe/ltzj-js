// Protocol traffic in the logger, in the shape of the game's own `[上行]` / `[下行]` lines
// (`NetRequest.toStringWithoutColor` and `NetResponse.toStringWithoutColor`).

import {
  describeFailure, isOk, ProtocolError,
  type GameResponse, type ProtocolClient, type ResponseEvent,
} from '@ltzj/protocol';
import type { Logger } from './types.ts';

export interface TrafficLogOptions {
  /** Request and response bodies are attached in full up to this many characters of JSON; beyond it only the head. Default 4096, 0 for no limit. */
  maxBodyChars?: number;
}

const toHex = (bytes: Uint8Array, count: number): string =>
  Buffer.from(bytes.subarray(0, count)).toString('hex').match(/.{2}/g)?.join(' ') ?? '';

/** What to call a response: the request's own down command when the ids match, else the command with that down id, else `error reply`. */
function downName(client: ProtocolClient, event: ResponseEvent): string {
  const id = event.response.head.cmdId;
  if (event.request.cmd.downId === id && event.request.cmd.down) return event.request.cmd.down;
  const match = client.catalog.commands.find((c) => c.downId === id);
  return match?.down ?? (isOk(event.response) ? `cmd ${id}` : 'error reply');
}

function bodyOf(text: string, maxBodyChars: number): Record<string, unknown> {
  if (maxBodyChars > 0 && text.length > maxBodyChars) return { bodyHead: text.slice(0, maxBodyChars), bodyChars: text.length };
  try {
    return { body: JSON.parse(text) as Record<string, unknown> };
  } catch {
    return { bodyText: text };
  }
}

/**
 * Logs every request (`debug`), every decoded response (`debug`, or `error` when the server reports
 * a failure) and every request without a usable response (`error`). Returns the unsubscribe function.
 * Bodies go through the logger's redactor, so `sid`, `token` and the like are masked.
 */
export function logTraffic(client: ProtocolClient, logger: Logger, options: TrafficLogOptions = {}): () => void {
  const maxBodyChars = options.maxBodyChars ?? 4096;
  const log = logger.child('net');
  const offRequest = client.on('request', (request) => {
    const title = `[上行] ${request.cmd.name}(${request.cmd.id}) ${request.channel} seq ${request.seq}`;
    log.debug(`${title} ${request.plain.length} B plain → ${request.cipher.length} B ${request.encrypt}()`, {
      event: 'request',
      data: {
        cmd: request.cmd.name, cmdId: request.cmd.id, channel: request.channel, seq: request.seq, url: request.url,
        plainBytes: request.plain.length, cipherBytes: request.cipher.length, ...bodyOf(request.json, maxBodyChars),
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
        cmd: event.request.cmd.name, down: name, cmdId: response.head.cmdId, status: event.status,
        responseBytes: event.bytes.length, ...bodyOf(event.text, maxBodyChars),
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
    log.error(`[下行] ${event.request.cmd.name}(${event.request.cmd.id}) no response: ${describeFailure(event.error)}`, {
      event: 'error',
      durationMs: event.durationMs,
      data: {
        cmd: event.request.cmd.name, channel: event.request.channel, seq: event.request.seq, status: event.status,
        responseBytes: event.bytes?.length,
      },
    });
  });
  return () => {
    offRequest();
    offResponse();
    offError();
  };
}
