import assert from 'node:assert/strict';
import { test } from 'node:test';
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

test('session: credentials, url and clear, all in memory', () => {
  const session = new Session();
  assert.equal(session.isLoggedIn, false);
  assert.equal(session.uid, '');
  session.setLogin({ uid: '7', sid: 's', openId: 'o', serverId: 3 }, 1_700_000_000_000);
  assert.equal(session.isLoggedIn, true);
  assert.equal(session.uid, '7');
  assert.equal(session.sid, 's');
  assert.equal(session.openId, 'o');
  session.data.url = 'https://zone.example/p.f';
  assert.equal(session.data.uid, '7');
  assert.equal(session.data.sid, 's');
  assert.equal(session.data.openId, 'o');
  assert.equal(session.data.serverId, 3);
  assert.equal(session.data.loggedInAt, 1_700_000_000_000);
  assert.equal(session.data.url, 'https://zone.example/p.f');

  // a session rebuilt from stored data is what the web console hands back to a ProtocolClient
  const restored = new Session({ ...session.data });
  assert.equal(restored.isLoggedIn, true);
  assert.equal(restored.url, 'https://zone.example/p.f');
  restored.clear();
  assert.equal(restored.isLoggedIn, false);
  assert.deepEqual(restored.data, {});
  assert.equal(session.isLoggedIn, true, 'clearing one session leaves another alone');
});
