// What the client and the server agree on: the request bodies with their rules, and the shapes of the
// JSON answers. The client imports the types only (`import type`), so zod stays on the server.

import type { Zone } from '@ltzj/protocol';
import { z } from 'zod';

/** `POST /api/echo` */
export const echoInput = z.object({ message: z.string().trim().min(1).max(200) });
export type EchoInput = z.infer<typeof echoInput>;

/** `GET /api/health` */
export interface Health {
  ok: true;
  /** When the process started, Unix ms. */
  startedAt: number;
  uptimeSeconds: number;
  pid: number;
  node: string;
}

/** `GET /api/zones`: `cfg_zone_data` of the packaged catalog; nothing goes over the network. */
export interface Zones {
  releaseZone: number;
  clientVersion: string;
  buildVersion: number;
  zones: Zone[];
}

/** One event of `GET /api/events`: the SSE `event` is `kind`, the SSE `id` is `id`. */
export interface ServerEvent<T = unknown> {
  id: number;
  kind: string;
  /** Unix ms. */
  at: number;
  data: T;
}

/** `kind: "request"`: one API call that was answered. */
export interface RequestEventData {
  method: string;
  path: string;
  status: number;
  durationMs: number;
}

/** `kind: "echo"` */
export interface EchoEventData {
  message: string;
}

/** The body of every error answer. */
export interface ApiError {
  error: string;
  /** The zod issues of a request body that did not validate. */
  issues?: unknown[];
}
