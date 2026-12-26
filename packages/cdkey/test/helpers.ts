// Test doubles for the client: a scripted `fetch` that records every call, and the list as RunJS
// answered it.

import { readFileSync } from 'node:fs';
import type { Fetch } from '../src/types.ts';

export interface Call {
  url: URL;
  method: string;
  headers: Headers;
  signal: AbortSignal | null | undefined;
}

export type Responder = (call: Call, index: number) => Response | Promise<Response> | undefined;

/** A `fetch` that hands each request to `respond`; an answer it does not give is an empty `{`. */
export function stubFetch(respond: Responder): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: Fetch = async (input, init) => {
    const call: Call = {
      url: new URL(String(input)),
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      signal: init?.signal,
    };
    calls.push(call);
    return await (respond(call, calls.length - 1) ?? json({}));
  };
  return { fetch, calls };
}

export function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
}

export function text(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

/** A request that never comes back, except through its signal. */
export function hang(signal: AbortSignal | null | undefined): Promise<Response> {
  return new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

/** `GET /transformer/project?id=e73c35` on 2026-12-26, with the owner's profile (nickname, username, avatar) blanked. */
export const FIXTURE = readFileSync(new URL('./fixtures/project.json', import.meta.url), 'utf8');
/** The JSON text in `data.js.source`. */
export const SOURCE = (JSON.parse(FIXTURE) as { data: { js: { source: string } } }).data.js.source;

export function projectAnswer(): Response {
  return new Response(FIXTURE, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });
}
