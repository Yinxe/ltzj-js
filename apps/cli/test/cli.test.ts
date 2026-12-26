import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseExpiry, type Cdkey, type CdkeyList } from '@ltzj/cdkey';
import { findCommand, loadCatalogSync } from '@ltzj/protocol';
import { has, numberFlag, parseArgs, parsePairs, parseValue, text } from '../src/args.ts';
import {
  DEFAULT_QR_FILE, LOGIN_CHANNEL_COMMANDS, cdkeyLines, noticeText, planQrDisplay, routeChannel, selectCdkeys,
} from '../src/commands.ts';
import { main } from '../src/index.ts';

const catalog = loadCatalogSync();
const cmd = (name: string) => findCommand(catalog, name, 'http')!;

test('parseArgs: --flag, --flag=value, --flag value, positionals', () => {
  const args = parseArgs(['send', 'UpCmdBuy', 'shopIndex=3', '--zone', '12', '--url=http://x/p.f', '--dry-run', '--verbose', '--json', '{"a":1}', '--quiet']);
  assert.deepEqual(args._, ['send', 'UpCmdBuy', 'shopIndex=3']);
  assert.deepEqual(args.flags, {
    zone: '12', url: 'http://x/p.f', 'dry-run': true, verbose: true, json: '{"a":1}', quiet: true,
  });
  assert.equal(has(args.flags, 'dry-run'), true);
  assert.equal(text(args.flags, 'url'), 'http://x/p.f');
  assert.equal(text(args.flags, 'dry-run'), undefined, 'a bare boolean carries no text');
  assert.equal(numberFlag(args.flags, 'zone'), 12);
  assert.equal(numberFlag(args.flags, 'missing'), undefined);
  assert.deepEqual(parseArgs(['--name', '--other']).flags, { name: '--other' }, 'the next token is taken even when it looks like a flag');
});

test('values parse as JSON when they parse, and stay text otherwise', () => {
  assert.equal(parseValue('3'), 3);
  assert.equal(parseValue('true'), true);
  assert.deepEqual(parseValue('{"a":1}'), { a: 1 });
  assert.equal(parseValue('android-official'), 'android-official');
  assert.equal(parseValue('a=b'), 'a=b');
  assert.deepEqual(parsePairs(['shopIndex=3', 'note=hi there', 'sd={"x":[1]}']), { shopIndex: 3, note: 'hi there', sd: { x: [1] } });
  assert.throws(() => parsePairs(['no-equals-sign']), /expected key=value, got "no-equals-sign"/);
  assert.throws(() => numberFlag({ seq: 'abc' }, 'seq'), /--seq needs a number, got "abc"/);
});

test('routeChannel: the connection the client uses, --channel to override', () => {
  const anonymous = { isLoggedIn: false, hasOpenId: false };
  const loggedIn = { isLoggedIn: true, hasOpenId: true };
  assert.deepEqual(routeChannel(cmd('UpCmdXsdkConfig'), anonymous, undefined), { channel: 'login', reason: 'the client sends it over the login connection' });
  assert.deepEqual(routeChannel(cmd('UpCmdIndex'), loggedIn, undefined), { channel: 'front', reason: 'logged in' });
  assert.equal(routeChannel(cmd('UpCmdIndex'), { isLoggedIn: false, hasOpenId: true }, undefined).channel, 'front', 'an openId is enough: the handshake establishes the session');
  assert.equal(routeChannel(cmd('UpCmdIndex'), anonymous, undefined).channel, 'login', 'still sent, so that it can be probed');
  assert.deepEqual(routeChannel(cmd('UpCmdIndex'), anonymous, 'front'), { channel: 'front', reason: '--channel front' });
  assert.throws(() => routeChannel(cmd('UpCmdIndex'), loggedIn, 'ws'), /--channel must be login or front/);
});

test('the login-channel command list only names HTTP commands', () => {
  for (const name of LOGIN_CHANNEL_COMMANDS) {
    assert.equal(cmd(name).name, name);
  }
  assert.ok(!LOGIN_CHANNEL_COMMANDS.has('UpCmdIndex'));
});

test('noticeText keeps short content and cuts long content', () => {
  assert.equal(noticeText({ title: 't', content: 'https://cdn/x.png', channel: -1, device: -1, type: 1, tab: 0, version: 1 }), 'https://cdn/x.png');
  assert.equal(noticeText({ title: 't', content: 'x'.repeat(250), channel: -1, device: -1, type: 1, tab: 0, version: 1 }, 10), 'xxxxxxxxxx…(+240)');
});

test('planQrDisplay: drawn in a terminal, otherwise an image file; --qr-out saves it either way', () => {
  const code = { uuid: 'u', appName: 'a', image: new Uint8Array(), dataUrl: 'data:image/jpeg;base64,', url: 'https://x', terminal: '█▀' };
  // a terminal: the code and a hint, nothing written
  assert.deepEqual(planQrDisplay(code, { tty: true, draw: true }), {
    file: undefined, qr: '█▀', notes: ['scan it with WeChat (微信 → 扫一扫)'],
  });
  assert.deepEqual(planQrDisplay(code, { tty: true, draw: true, file: 'qr.jpg' }), {
    file: 'qr.jpg', qr: '█▀', notes: ['scan it with WeChat (微信 → 扫一扫); image saved to qr.jpg'],
  });
  // no terminal to draw in, --no-qr, or an image that could not be read: a file to open, and why
  const hint = `open ${DEFAULT_QR_FILE} and scan it with WeChat`;
  assert.deepEqual(planQrDisplay(code, { tty: false, draw: true }), { file: DEFAULT_QR_FILE, notes: [`the QR code is not drawn (no terminal to draw it in): ${hint}`] });
  assert.deepEqual(planQrDisplay(code, { tty: true, draw: false }), { file: DEFAULT_QR_FILE, notes: [`the QR code is not drawn (--no-qr): ${hint}`] });
  const unreadable = { ...code, terminal: undefined, url: undefined, error: 'not a JPEG (image/png)' };
  assert.deepEqual(planQrDisplay(unreadable, { tty: true, draw: true }), { file: DEFAULT_QR_FILE, notes: [`the QR code is not drawn (not a JPEG (image/png)): ${hint}`] });
  assert.equal(DEFAULT_QR_FILE, 'ltzj-qrcode.jpg');
});

/** 2027-01-01T00:00:00+08:00: the moment a code dated 2026/12/31 ends. */
const DAY_END = Date.UTC(2026, 11, 31, 16);
const entry = (code: string, e?: string, isNew = false, rewards: Cdkey['rewards'] = [], note?: string): Cdkey =>
  ({ code, rewards, expiry: parseExpiry(e), isNew, ...(note ? { note } : {}) });
const CDKEYS: CdkeyList = {
  updatedAt: '2026/12/26',
  rewardKeys: ['钻石', '金币'],
  pageUrl: 'https://runjs.work/projects/e73c35',
  idList: [],
  url: 'https://runjs.work/transformer/project?id=e73c35',
  fetchedAt: 0,
  codes: [
    entry('old', '2026/12/30'),
    entry('vip111', '永久', false, [{ name: '钻石', amount: 20 }, { name: '金币', amount: 2000 }]),
    entry('ZikLZKIk', '2026/12/31', true, [{ name: '钻石', amount: 88 }], '6烈火'),
    entry('odd', 'soon', false, [{ name: '钻石', amount: 0, text: '一套' }]),
    entry('bare'),
  ],
};

test('selectCdkeys: those that can still be used; --all, --new and --code pick otherwise', () => {
  const names = (codes: Cdkey[]) => codes.map((code) => code.code);
  assert.deepEqual(names(selectCdkeys(CDKEYS, { at: DAY_END - 1 })), ['vip111', 'ZikLZKIk', 'odd', 'bare']);
  assert.deepEqual(names(selectCdkeys(CDKEYS, { at: DAY_END })), ['vip111', 'odd', 'bare']);
  assert.deepEqual(names(selectCdkeys(CDKEYS, { all: true, at: DAY_END })), ['old', 'vip111', 'ZikLZKIk', 'odd', 'bare']);
  assert.deepEqual(names(selectCdkeys(CDKEYS, { fresh: true, at: DAY_END - 1 })), ['ZikLZKIk']);
  assert.deepEqual(names(selectCdkeys(CDKEYS, { fresh: true, at: DAY_END })), []);
  // one code whatever its expiry
  assert.deepEqual(names(selectCdkeys(CDKEYS, { code: ' old ', at: DAY_END })), ['old']);
  assert.throws(() => selectCdkeys(CDKEYS, { code: 'nope' }), /--code: "nope" is not in the list/);
});

test('cdkeyLines: one line per code, aligned, with the rewards by name', () => {
  assert.deepEqual(cdkeyLines(selectCdkeys(CDKEYS, { all: true })), [
    '  old       until 2026/12/30 —',
    '  vip111    permanent        钻石×20、金币×2000',
    '* ZikLZKIk  until 2026/12/31 钻石×88  (6烈火)',
    '  odd       expiry soon      钻石×一套',
    '  bare      expiry unknown   —',
  ]);
  assert.deepEqual(cdkeyLines([]), []);
});

test('main: --help prints the usage, no command at all is an error, an unknown command rejects', async () => {
  const lines: string[] = [];
  const write = process.stdout.write.bind(process.stdout);
  (process.stdout as { write: unknown }).write = ((chunk: string) => { lines.push(chunk); return true; }) as never;
  try {
    assert.equal(await main(['--help']), 0);
    assert.equal(await main(['send', '--help']), 0, 'help wins over the command');
    assert.equal(await main([]), 1);
  } finally {
    (process.stdout as { write: unknown }).write = write;
  }
  assert.equal(lines.length, 3);
  assert.match(lines.join(''), /ltzj <command>/);
  assert.match(lines.join(''), /qr-login \[--wait S\] \[--qr-out FILE\] \[--no-qr\]/);
  assert.match(lines.join(''), /cdkey \[--all\] \[--new\] \[--code CODE\]/);
  await assert.rejects(main(['nope']), /unknown command "nope"; run "ltzj --help"/);
});
