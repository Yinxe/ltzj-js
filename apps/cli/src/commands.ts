// One function per subcommand; each returns the exit code: 0 ok, 2 the server said no, 1 anything else.

import { readFileSync, writeFileSync } from 'node:fs';
import { formatSelfCheck, selfCheck } from '@ltzj/ns';
import {
  activeCdkeys, fetchCdkeys, findCdkey, newCdkeys, type Cdkey, type CdkeyList,
} from '@ltzj/cdkey';
import { NOTICE_CHANNEL, type ClientPipelineReport, type NoticeEntry, type XsdkLoginResult } from '@ltzj/features';
import {
  androidHttp, ANDROID_CONSCRYPT_TLS, ANDROID_COCOS_HTTP, ANDROID_DEVICES, describeTlsFingerprint, errorCodeName,
  findCommand, isOk, listFields, tlsAgentOptions, wireHeaders, type Command, type SendOptions,
} from '@ltzj/protocol';
import { WeChatQrLogin, type QrCodeEvent } from '@ltzj/wechat-qr';
import { has, numberFlag, parsePairs, parseValue, text } from './args.ts';
import { deviceUserAgent, type Context } from './context.ts';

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
  const output: Record<string, unknown> = {
    openId, uid: result.uid, sid: result.sid, serverId: result.serverId, flowType: result.flowType, registered: result.registered,
  };
  if (has(ctx.flags, 'pipeline')) {
    const report = await ctx.features.pipeline.run();
    ctx.saveSession();
    output.pipeline = pipelineView(report);
  }
  out(JSON.stringify(output, null, has(ctx.flags, 'quiet') ? undefined : 2));
  ctx.note(`logged in as uid ${result.uid}; ${sessionLine(ctx)}`);
  return 0;
}

/** The report `--pipeline` prints: which requests went out, how long each was held back, what was skipped. */
export function pipelineView(report: ClientPipelineReport): Record<string, unknown> {
  return {
    requests: report.steps.map((step) => `${step.step} ${step.cmd} (${step.channel}, ${step.delayMs} ms)`),
    vars: report.vars,
    skipped: report.skipped,
    durationMs: report.durationMs,
  };
}

/** In the working directory, when `qr-login` cannot draw the code and `--qr-out` is not given. */
export const DEFAULT_QR_FILE = 'ltzj-qrcode.jpg';

export interface QrDisplayPlan {
  /** Where the image is written, when it is. */
  file?: string;
  /** The QR code, for a terminal. */
  qr?: string;
  /** Status lines. */
  notes: string[];
}

/**
 * How the QR code reaches the user: drawn in the terminal when there is one to draw in and the
 * image could be read, otherwise as an image file to open; `file` (`--qr-out`) saves it either way.
 */
export function planQrDisplay(code: QrCodeEvent, options: { file?: string; tty: boolean; draw: boolean }): QrDisplayPlan {
  const draw = options.draw && options.tty && code.terminal !== undefined;
  const file = options.file ?? (draw ? undefined : DEFAULT_QR_FILE);
  if (draw) {
    return { file, qr: code.terminal, notes: [`scan it with WeChat (微信 → 扫一扫)${file === undefined ? '' : `; image saved to ${file}`}`] };
  }
  const reason = !options.draw ? '--no-qr' : !options.tty ? 'no terminal to draw it in' : code.error ?? 'the image could not be read';
  return { file, notes: [`the QR code is not drawn (${reason}): open ${file} and scan it with WeChat`] };
}

function showQrcode(ctx: Context, code: QrCodeEvent): void {
  const plan = planQrDisplay(code, {
    file: text(ctx.flags, 'qr-out'),
    tty: process.stderr.isTTY === true && process.env.NO_COLOR === undefined,
    draw: !has(ctx.flags, 'no-qr'),
  });
  if (plan.file !== undefined) writeFileSync(plan.file, code.image);
  // the code itself, not a status line: `--quiet` does not take it away
  if (plan.qr !== undefined) process.stderr.write(`${plan.qr}\n`);
  for (const note of plan.notes) ctx.note(note);
}

/**
 * WeChat QR code login: `UpCmdXsdkConfig` names the UG SDK's server and key, `@ltzj/wechat-qr`
 * obtains the `loginResult` through the QR code, then the login pipeline runs as after any SDK login.
 */
export async function qrLogin(ctx: Context): Promise<number> {
  const seconds = numberFlag(ctx.flags, 'seconds') ?? 0;
  const wait = numberFlag(ctx.flags, 'wait');
  ctx.features.auth.beginPipeline();
  const config = await ctx.features.auth.xsdkConfig();
  const qr = new WeChatQrLogin({
    appId: text(ctx.flags, 'wx-app-id'),
    ug: { baseUrl: config.url, appId: String(config.id), appKey: config.key },
    deviceId: text(ctx.flags, 'device-id'),
    deviceIdFile: ctx.deviceIdFile,
    log: ctx.log,
    timeoutMs: wait === undefined ? undefined : wait * 1000,
  });
  qr.on('scanned', () => ctx.note('scanned; confirm the login on the phone'));
  qr.on('qrcode', (code) => showQrcode(ctx, code));

  const result = await ctx.features.loginWith(qr, { pipeline: has(ctx.flags, 'pipeline') });
  ctx.saveSession();
  const { uid, name, accountType, newAccount } = result.loginResult;
  const output: Record<string, unknown> = {
    openId: result.openId,
    uid: result.login.uid,
    sid: result.login.sid,
    serverId: result.login.serverId,
    flowType: result.login.flowType,
    registered: result.login.registered,
    sdk: { uid, name, accountType, newAccount },
  };
  if (result.pipeline) output.pipeline = pipelineView(result.pipeline);
  ctx.note(`logged in as uid ${result.login.uid} (SDK account type ${accountType}); ${sessionLine(ctx)}`);
  if (seconds > 0) {
    const beat = ctx.features.heartbeat;
    beat.start();
    ctx.note(`heartbeat every ${beat.intervalMs} ms for ${seconds} s`);
    const { answered, timedOut } = await holdHeartbeat(ctx, seconds);
    output.heartbeat = { sent: beat.sent, received: beat.received, answered, timedOut };
  }
  out(JSON.stringify(output, null, has(ctx.flags, 'quiet') ? undefined : 2));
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
  beat.start();
  ctx.note(`every ${beat.intervalMs} ms, ${seconds > 0 ? `for ${seconds} s` : 'until Ctrl-C'}; ${sessionLine(ctx)}`);
  const { answered, timedOut } = await holdHeartbeat(ctx, seconds);
  out(JSON.stringify({ sent: beat.sent, received: beat.received, answered, timedOut }));
  return timedOut ? 2 : 0;
}

/** Counts the heartbeat's answers until `seconds` are over or Ctrl-C arrives (Ctrl-C only when 0), then stops it. */
function holdHeartbeat(ctx: Context, seconds: number): Promise<{ answered: number; timedOut: boolean }> {
  const beat = ctx.features.heartbeat;
  let answered = 0;
  let timedOut = false;
  let onInterrupt: () => void = () => undefined;
  beat.on('response', () => {
    answered += 1;
    ctx.log.child('cli').info(`heartbeat ${answered} answered`, { event: 'cli.heartbeat' });
  });
  beat.on('timeout', () => {
    timedOut = true;
  });
  const interrupted = new Promise<void>((resolve) => {
    onInterrupt = () => resolve();
    process.once('SIGINT', onInterrupt);
    process.once('SIGTERM', onInterrupt);
  });
  // the heartbeat's own timers are unref'd, so something has to hold the process up
  const keepAlive = setInterval(() => undefined, 60_000);
  return (async () => {
    try {
      if (seconds > 0) await Promise.race([interrupted, new Promise((resolve) => setTimeout(resolve, seconds * 1000))]);
      else await interrupted;
    } finally {
      clearInterval(keepAlive);
      process.off('SIGINT', onInterrupt);
      process.off('SIGTERM', onInterrupt);
      beat.stop();
    }
    return { answered, timedOut };
  })();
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

export interface CdkeyView {
  /** `--code`: that one code, whatever its expiry. */
  code?: string;
  /** `--all`: with the codes whose expiry day is over. */
  all?: boolean;
  /** `--new`: only the codes the source marks as new. */
  fresh?: boolean;
  /** Default now. */
  at?: number;
}

/** Which of a list's codes a `cdkey` run shows: by default the ones that can still be used. */
export function selectCdkeys(list: CdkeyList, view: CdkeyView = {}): Cdkey[] {
  if (view.code !== undefined) {
    const found = findCdkey(list.codes, view.code);
    if (!found) throw new Error(`--code: "${view.code}" is not in the list`);
    return [found];
  }
  const picked = view.fresh ? newCdkeys(list.codes) : list.codes;
  return view.all ? picked : activeCdkeys(picked, view.at);
}

/** One line per code for `--text`: `*` marks the new ones, the note of a code stands in brackets. */
export function cdkeyLines(codes: readonly Cdkey[]): string[] {
  const width = Math.max(0, ...codes.map((code) => code.code.length));
  return codes.map((code) => {
    const { expiry } = code;
    const until = expiry.permanent
      ? 'permanent'
      : expiry.endsAt === undefined ? `expiry ${expiry.text || 'unknown'}` : `until ${expiry.text}`;
    const rewards = code.rewards.map((reward) => `${reward.name}×${reward.text ?? reward.amount}`).join('、');
    return `${code.isNew ? '* ' : '  '}${code.code.padEnd(width)}  ${until.padEnd(17)}${rewards || '—'}${code.note ? `  (${code.note})` : ''}`;
  });
}

function cdkeyHead(list: CdkeyList): string {
  return `${list.codes.length} cdkey(s) from RunJS, updated ${list.updatedAt || '—'}${list.pageUrl ? ` (${list.pageUrl})` : ''}`;
}

/**
 * The latest 兑换码 from the list on RunJS (`@ltzj/cdkey`), by default the ones that can still be
 * used. Redeeming one is `UpCmdCdKey`, which this does not do.
 */
export async function cdkey(ctx: Context): Promise<number> {
  const list = await fetchCdkeys({ timeoutMs: numberFlag(ctx.flags, 'timeout') });
  const shown = selectCdkeys(list, {
    code: text(ctx.flags, 'code'),
    all: has(ctx.flags, 'all'),
    fresh: has(ctx.flags, 'new'),
  });
  const head = cdkeyHead(list);
  if (has(ctx.flags, 'text')) {
    out(`${shown.length === list.codes.length ? head : `${shown.length} of ${head}`}; * marks the new ones`);
    for (const line of cdkeyLines(shown)) out(line);
  } else {
    ctx.note(`${shown.length} shown of ${head}`);
    out(JSON.stringify({ ...list, codes: shown }, null, has(ctx.flags, 'quiet') ? undefined : 2));
  }
  return 0;
}

/** Offline: what every request puts on the wire, headers in order and the TLS settings. */
export function fingerprint(ctx: Context): number {
  const userAgent = deviceUserAgent(ctx.flags);
  const url = new URL(ctx.protocol.url);
  const headers = wireHeaders(androidHttp(userAgent), { url, bodyLength: 474 });
  const pairs: Record<string, string> = {};
  for (let i = 0; i < headers.length; i += 2) pairs[headers[i]!] = headers[i + 1]!;
  out(JSON.stringify({
    url: url.href,
    transport: 'node:https (HTTP/1.1, one kept-alive socket)',
    http: { name: ANDROID_COCOS_HTTP.name, order: headers.filter((_, i) => i % 2 === 0), headers: pairs },
    tls: {
      name: ANDROID_CONSCRYPT_TLS.name,
      summary: describeTlsFingerprint(ANDROID_CONSCRYPT_TLS),
      source: ANDROID_CONSCRYPT_TLS.source,
      gap: ANDROID_CONSCRYPT_TLS.gap,
      options: tlsAgentOptions(ANDROID_CONSCRYPT_TLS),
    },
    devices: Object.keys(ANDROID_DEVICES),
  }, null, 2));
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
