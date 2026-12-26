import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { errorCodeName, findCommand, HTTP_COMMAND_COUNT, loadCatalog, loadCatalogSync, RELEASE_ZONE, WS_COMMAND_COUNT } from '../src/index.ts';
import { Session } from '../src/session.ts';

const catalog = loadCatalogSync();

test('the packaged catalog is the live 1.33.1 one', () => {
  assert.equal(catalog.constants.buildVersion, 13301);
  assert.equal(catalog.constants.clientVersion, '1.33.1');
  assert.equal(catalog.commands.length, HTTP_COMMAND_COUNT + WS_COMMAND_COUNT);
  assert.equal(catalog.commands.filter((c) => c.channel === 'http').length, HTTP_COMMAND_COUNT);
  assert.equal(catalog.constants.requestHeadVersion, 0);
  assert.equal(catalog.zones.find((z) => z.id === RELEASE_ZONE)?.url, 'https://wxmini.jj5agame.com/p.f');
  assert.match(catalog.source.bundle, /index\.[0-9a-f]+\.js$/);
});

test('loadCatalog() reads the same catalog asynchronously', async () => {
  const loaded = await loadCatalog();
  assert.equal(loaded.commands.length, catalog.commands.length);
});

test('commands are found by name, class, id and case-insensitively; HTTP wins', () => {
  assert.equal(findCommand(catalog, 'UpCmdBuy')?.id, 11);
  assert.equal(findCommand(catalog, 'BuyRequestData')?.name, 'UpCmdBuy');
  assert.equal(findCommand(catalog, 11)?.name, 'UpCmdBuy');
  assert.equal(findCommand(catalog, 'upcmdbuy')?.name, 'UpCmdBuy');
  assert.equal(findCommand(catalog, 10001)?.name, 'UpCmdLoginWS');
  assert.equal(findCommand(catalog, 'UpCmdNope'), undefined);
});

test('error codes resolve to their NetErrorCode names', () => {
  assert.equal(errorCodeName(catalog, 29), 'ClientVersionTooLow');
  assert.equal(errorCodeName(catalog, 3), 'ErrorSequence');
  assert.equal(errorCodeName(catalog, 4), 'SessionInvalid');
  assert.equal(errorCodeName(catalog, 99999), undefined);
});

test('session: credentials, clear, and a file only its owner can read', (context: TestContext) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ltzj-session-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'nested', 'session.json');

  const session = new Session();
  assert.equal(session.isLoggedIn, false);
  session.setLogin({ uid: '7', sid: 's', openId: 'o', serverId: 3 }, 1_700_000_000_000);
  assert.equal(session.isLoggedIn, true);
  assert.equal(session.uid, '7');
  assert.equal(session.sid, 's');
  assert.equal(session.openId, 'o');
  session.data.url = 'https://zone.example/p.f';
  session.save(file);
  const mode = statSync(file).mode & 0o777;
  assert.equal(mode, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {
    uid: '7', sid: 's', openId: 'o', serverId: 3, loggedInAt: 1_700_000_000_000, url: 'https://zone.example/p.f',
  });

  const loaded = Session.load(file);
  assert.equal(loaded.uid, '7');
  assert.equal(loaded.sid, 's');
  assert.equal(loaded.url, 'https://zone.example/p.f');
  loaded.clear();
  assert.equal(loaded.isLoggedIn, false);
  loaded.save(); // writes back to the file it was loaded from
  assert.equal(Session.load(file).isLoggedIn, false);
});

test('session: a missing file is an empty session, a corrupt one is an error', (context: TestContext) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ltzj-session-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const missing = path.join(dir, 'missing.json');
  assert.equal(Session.load(missing).isLoggedIn, false);
  const corrupt = path.join(dir, 'corrupt.json');
  writeFileSync(corrupt, '[1, 2]');
  assert.throws(() => Session.load(corrupt), /is not a session file/);
  assert.throws(() => new Session().save(), /no session file/);
});
