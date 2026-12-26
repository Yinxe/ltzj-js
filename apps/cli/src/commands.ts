// One function per subcommand; each returns the exit code: 0 ok, 2 the server said no, 1 anything else.

import { readFileSync, writeFileSync } from 'node:fs';
import { formatSelfCheck, selfCheck } from '@ltzj/ns';
import { NOTICE_CHANNEL, type NoticeEntry, type XsdkLoginResult } from '@ltzj/features';
import {
  errorCodeName, findCommand, isOk, listFields, type Command, type SendOptions,
} from '@ltzj/protocol';
import { has, numberFlag, parsePairs, parseValue, text } from './args.ts';
import type { Context } from './context.ts';

/** What the client sends over the login connection (`NetClient.sendLogin`): `UILogin.ts`, `MaintainMgr.ts`. */
export const LOGIN_CHANNEL_COMMANDS: ReadonlySet<string> = new Set([
  'UpCmdXsdkConfig', 'UpCmdMaintainInfo', 'UpCmdAppLogin', 'UpCmdOwnLogin', 'UpCmdQqLogin',
  'UpCmdWxMiniLogin', 'UpCmdZfbMiniLogin', 'UpCmdDyMiniLogin', 'UpCmdDyMgAppLogin', 'UpCmdLateLogin',
]);

export type Channel = 'login' | 'front';

export interface Routing {
  channel: Channel;
  reason: string;
}

/**
 * `--channel` wins. Otherwise the connection the client uses for the command; a front-connection
 * command without any session is still sent, over the login connection, so that it can be probed.
 */
export function routeChannel(
  cmd: Command,
  session: { isLoggedIn: boolean; hasOpenId: boolean },
  forced: string | undefined,
): Routing {
  if (forced !== undefined) {
    if (forced !== 'login' && forced !== 'front') throw new Error(`--channel must be login or front, got "${forced}"`);
    return { channel: forced, reason: `--channel ${forced}` };
  }
  if (LOGIN_CHANNEL_COMMANDS.has(cmd.name)) return { channel: 'login', reason: 'the client sends it over the login connection' };
  if (session.isLoggedIn || session.hasOpenId) return { channel: 'front', reason: 'logged in' };
  return { channel: 'login', reason: 'no session: sent over the login connection, which the client would not do' };
}

function asRecord(value: unknown, flag: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${flag} needs a JSON object, got ${JSON.stringify(value)}`);
  }
  return value as Record<string, unknown>;
}

function out(line: string): void {
  process.stdout.write(`${line}\n`);
}

function sessionLine(ctx: Context): string {
  if (ctx.sessionFile === undefined) return 'state not saved (--no-state)';
  const name = ctx.sessionFile === `${process.cwd()}/.ltzj-session.json` ? '.ltzj-session.json' : ctx.sessionFile;
  return `state ${name}: uid=${ctx.session.uid || '—'} sid=${ctx.session.sid ? ctx.mask(ctx.session.sid) : '—'}`
    + ` openId=${ctx.session.openId ? ctx.mask(ctx.session.openId) : '—'}`;
}

const magicOf = (bytes: Uint8Array): string => Buffer.from(bytes.subarray(0, 4)).toString('latin1');

export function zones(ctx: Context): number {
  for (const z of ctx.protocol.catalog.zones) {
    out(`${String(z.id).padStart(2)}  ${(z.const ?? '').padEnd(13)} ${z.desc.padEnd(10)} ${z.url}${z.url2 ? `  (backup ${z.url2})` : ''}`);
  }
  return 0;
}

export function cmds(ctx: Context, rest: string[]): number {
  const keyword = (rest[0] ?? '').toLowerCase();
  for (const c of ctx.protocol.catalog.commands) {
    if (c.channel !== 'http' || !`${c.name} ${c.class ?? ''}`.toLowerCase().includes(keyword)) continue;
    out(`${String(c.id).padStart(3)}  ${c.name.padEnd(44)} ${(c.class ?? '—').padEnd(36)} ${listFields(c, 14)}`);
  }
  return 0;
}

export function show(ctx: Context, rest: string[]): number {
  const cmd = findCommand(ctx.protocol.catalog, rest[0] ?? '', 'http');
  if (!cmd) throw new Error(`unknown command "${rest[0] ?? ''}"`);
  out(JSON.stringify(cmd, null, 2));
  return 0;
}

export async function send(ctx: Context, rest: string[]): Promise<number> {
  const { flags } = ctx;
  const [key, ...pairs] = rest;
  if (!key) throw new Error('send needs a command: send <UpCmdName|cmdId> [key=value …]');
  const cmd = findCommand(ctx.protocol.catalog, key, 'http');
  if (!cmd) throw new Error(`unknown HTTP command "${key}"; try "cmds ${key}"`);
  const json = text(flags, 'json');
  const input = { ...(json === undefined ? {} : asRecord(parseValue(json), '--json')), ...parsePairs(pairs) };
  const seq = numberFlag(flags, 'seq');
  const { channel, reason } = routeChannel(cmd, {
    isLoggedIn: ctx.session.isLoggedIn,
    hasOpenId: ctx.session.openId !== '',
  }, text(flags, 'channel'));

  // the front connection has to be open before anything but the handshake goes over it
  if (channel === 'front' && seq === undefined) {
    const sid = text(flags, 'sid');
    const uid = text(flags, 'uid');
    if (sid !== undefined || uid !== undefined) {
      ctx.session.data.sid = sid ?? ctx.session.sid;
      ctx.session.data.uid = uid ?? ctx.session.uid;
      if (!ctx.session.isLoggedIn) throw new Error('--sid/--uid: both are needed to adopt a front connection');
      ctx.protocol.front.adopt();
      ctx.note('front connection adopted from --sid/--uid; the client always handshakes instead');
    } else {
      const opened = await ctx.features.ensureLoggedIn();
      if (opened) ctx.note(`front connection opened with UpCmdLogin: uid ${opened.uid}`);
    }
  }
  const options: SendOptions = { allowFailure: true };
  if (cmd.name === 'UpCmdIndex') options.data2 = '';

  if (has(flags, 'dry-run')) {
    const request = ctx.protocol.prepare(channel, cmd.name, input, options, seq);
    ctx.note(`POST ${request.url} (${channel}; ${reason})`);
    out(request.json);
    ctx.note(`→ ns.${request.encrypt}(): ${request.cipher.length} bytes (${request.plain.length} plain), magic ${magicOf(request.cipher)}`);
    ctx.log.child('net').debug(
      `[上行] ${request.cmd.name}(${request.cmd.id}) ${request.channel} seq ${request.seq} ${request.plain.length} B plain → ${request.cipher.length} B ${request.encrypt}() (dry run)`,
      { event: 'request', data: { body: JSON.parse(request.json) as Record<string, unknown> } },
    );
    return 0;
  }

  let seqUsed = seq ?? 0;
  let raw: Uint8Array | undefined;
  let status: number | undefined;
  ctx.protocol.on('request', (request) => { seqUsed = request.seq; });
  ctx.protocol.on('response', (event) => {
    raw = event.bytes;
    status = event.status;
  });
  const response = seq === undefined
    ? await ctx.protocol.send(channel, cmd.name, input, options)
    : await ctx.protocol.sendPrepared(ctx.protocol.prepare(channel, cmd.name, input, options, seq), options);
  const saveRaw = text(flags, 'save-raw');
  if (saveRaw !== undefined && raw !== undefined) writeFileSync(saveRaw, raw);
  ctx.saveSession();

  const ok = isOk(response);
  const failure = ok ? '' : `: ${errorCodeName(ctx.protocol.catalog, response.head.state) ?? 'Unknown'}(${response.head.state}) ${response.head.msg}`;
  ctx.note(`${cmd.name}(${cmd.id}) → ${response.head.cmdId} seq ${seqUsed} ${channel} HTTP ${status} ${raw?.length ?? '?'} bytes ${ok ? 'ok' : 'FAILED'}${failure}`);
  ctx.note(sessionLine(ctx));
  out(JSON.stringify(response, null, has(flags, 'quiet') ? undefined : 2));
  return ok ? 0 : 2;
}

export async function appLogin(ctx: Context): Promise<number> {
  const result = text(ctx.flags, 'result');
  if (result === undefined) throw new Error('app-login needs --result JSON: the loginResult the UG SDK hands the game');
  const loginResult = asRecord(parseValue(result), '--result') as unknown as XsdkLoginResult;
  ctx.features.auth.beginPipeline();
  const { openId } = await ctx.features.auth.appLogin(loginResult);
  ctx.saveSession();
  out(JSON.stringify({ openId }, null, 2));
  ctx.note(`openId saved; continue with: login${sessionLine(ctx)}`);
  return 0;
}

export async function login(ctx: Context): Promise<number> {
  const openId = text(ctx.flags, 'open-id') ?? ctx.session.openId;
  if (!openId) {
    throw new Error('login needs --open-id ID, or an openId saved by app-login; docs/api.md describes how the game gets it');
  }
  const result = await ctx.features.login({ openId, flowType: numberFlag(ctx.flags, 'flow-type') });
  ctx.saveSession();
  out(JSON.stringify({
    openId, uid: result.uid, sid: result.sid, serverId: result.serverId, flowType: result.flowType, registered: result.registered,
  }, null, 2));
  ctx.note(`logged in as uid ${result.uid}; ${sessionLine(ctx)}`);
  return 0;
}

export function logout(ctx: Context): number {
  ctx.features.logout();
  ctx.saveSession();
  ctx.note('logged out: heartbeat stopped, session cleared. The client logs out through the SDK and restarts; no request goes out.');
  return 0;
}

export async function heartbeat(ctx: Context): Promise<number> {
  const seconds = numberFlag(ctx.flags, 'seconds') ?? 0;
  await ctx.features.ensureLoggedIn();
  const beat = ctx.features.heartbeat;
  let answered = 0;
  let timedOut = false;
  beat.on('response', () => {
    answered += 1;
    ctx.log.child('cli').info(`heartbeat ${answered} answered`, { event: 'cli.heartbeat' });
  });
  beat.on('timeout', () => {
    timedOut = true;
  });
  beat.start();
  ctx.note(`every ${beat.intervalMs} ms, ${seconds > 0 ? `for ${seconds} s` : 'until Ctrl-C'}; ${sessionLine(ctx)}`);
  const interrupted = new Promise<void>((resolve) => {
    process.once('SIGINT', () => resolve());
    process.once('SIGTERM', () => resolve());
  });
  // the heartbeat's own timers are unref'd, so something has to hold the process up
  const keepAlive = setInterval(() => undefined, 60_000);
  try {
    if (seconds > 0) await Promise.race([interrupted, new Promise((resolve) => setTimeout(resolve, seconds * 1000))]);
    else await interrupted;
  } finally {
    clearInterval(keepAlive);
    beat.stop();
  }
  out(JSON.stringify({ sent: beat.sent, received: beat.received, answered, timedOut }));
  return timedOut ? 2 : 0;
}

function channelName(channel: number): string {
  return Object.entries(NOTICE_CHANNEL).find(([, value]) => value === channel)?.[0] ?? String(channel);
}

/** Announcement content is text or a URL (头图); one readable line either way. */
export function noticeText(notice: NoticeEntry, maxChars = 200): string {
  const content = String(notice.content ?? '');
  return content.length > maxChars ? `${content.slice(0, maxChars)}…(+${content.length - maxChars})` : content;
}

export async function notices(ctx: Context): Promise<number> {
  const result = await ctx.features.fetchNotices({ channel: numberFlag(ctx.flags, 'channel') });
  const list = has(ctx.flags, 'all') ? result.all : result.shown;
  if (has(ctx.flags, 'text')) {
    out(`${list.length} notice(s) from ${result.url} (${result.source})`);
    for (const notice of list) {
      out(`- [${channelName(notice.channel)}, device ${notice.device}] ${notice.title}  ${notice.startDate ?? '—'} → ${notice.endDate ?? '—'}, v${notice.version}`);
      out(`    ${noticeText(notice)}`);
    }
  } else {
    out(JSON.stringify(list, null, has(ctx.flags, 'quiet') ? undefined : 2));
  }
  return 0;
}

export async function decrypt(_ctx: Context, rest: string[]): Promise<number> {
  const file = rest[0];
  if (!file) throw new Error('decrypt needs a file: decrypt FILE');
  const response = _ctx.features.decryptResponse(new Uint8Array(readFileSync(file)));
  out(JSON.stringify(response, null, 2));
  return 0;
}

const HEAD_KEYS = [
  'cmdDataSplitLength', 'cmdId', 'cmdLength', 'cmdSequence', 'cmdVersion', 'headVersion', 'timestamp',
  'crcVerify', 'platform', 'reconnect', 'sid', 'uid', 'os',
];

/** Offline: the ns self-check, then the request layout and encryption of a request that is never sent. */
export async function selftest(ctx: Context): Promise<number> {
  const check = await selfCheck(text(ctx.flags, 'wasm'));
  out(formatSelfCheck(check));
  const request = ctx.protocol.prepare('login', 'UpCmdXsdkConfig');
  const pve = ctx.protocol.prepare('login', 'UpCmdPveGameEnd');
  const checks: [string, boolean, string][] = [
    ['head layout', JSON.stringify(Object.keys(request.body.head)) === JSON.stringify(HEAD_KEYS)
      && Object.keys(request.body).join() === 'head', JSON.stringify(request.body)],
    ['magic', magicOf(request.cipher) === 'LTZJ', magicOf(request.cipher)],
    ['size', request.cipher.length === request.plain.length + 260, `${request.plain.length} plain → ${request.cipher.length} cipher`],
    ['pve uses ge', pve.encrypt === 'ge' && pve.cipher.length === pve.plain.length + 260, `${pve.plain.length} plain → ${pve.cipher.length} cipher`],
  ];
  let ok = check.ok;
  for (const [label, pass, detail] of checks) {
    ok &&= pass;
    out(`${label.padEnd(14)}${pass ? 'ok  ' : 'FAIL'} ${detail}`);
  }
  out(`build version  ${ctx.protocol.buildVersion} (client ${ctx.protocol.catalog.constants.clientVersion})`);
  return ok ? 0 : 1;
}
