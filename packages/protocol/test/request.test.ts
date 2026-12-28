import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBody, buildHead, type RequestBody } from '../src/request.ts';
import { loadCatalogSync } from '../src/catalog.ts';

const catalog = loadCatalogSync();
const constants = catalog.constants;
const base = {
  seq: 1,
  sid: '',
  uid: '',
  timestamp: 1_700_000_000_000,
  os: 'Android',
  buildVersion: constants.buildVersion,
};
const byName = (name: string) => {
  const cmd = catalog.commands.find((c) => c.name === name && c.channel === 'http');
  if (!cmd) throw new Error(`no command ${name}`);
  return cmd;
};

test('head follows the HeadData constructor order and RequestDataBase.doCreate', () => {
  const head = buildHead(byName('UpCmdXsdkConfig'), constants, base);
  assert.deepEqual(Object.keys(head), [
    'cmdDataSplitLength',
    'cmdId',
    'cmdLength',
    'cmdSequence',
    'cmdVersion',
    'headVersion',
    'timestamp',
    'crcVerify',
    'platform',
    'reconnect',
    'sid',
    'uid',
    'os',
  ]);
  assert.deepEqual(head, {
    cmdDataSplitLength: 0,
    cmdId: 261,
    cmdLength: 0,
    cmdSequence: 1,
    cmdVersion: constants.buildVersion,
    headVersion: constants.requestHeadVersion,
    timestamp: 1_700_000_000_000,
    crcVerify: 0,
    platform: 0,
    reconnect: false,
    sid: '',
    uid: '',
    os: 'Android',
  });
  assert.equal(constants.requestHeadVersion, 0);
  assert.equal(constants.buildVersion, 13301);
});

test('the body is head plus the request class fields: no body-level session fields', () => {
  const body: RequestBody = buildBody(byName('UpCmdIndex'), constants, {}, base);
  assert.deepEqual(
    Object.keys(body),
    ['head'],
    'RequestDataBase declares sid/uid/... as void 0 and never assigns them',
  );
  const text = JSON.stringify(body);
  assert.ok(!text.includes('"reconnect":false,"platform"'), text);
});

test('a field the caller set is sent, a literal default is sent, an unset field is not, unknown fields pass through', () => {
  const body = buildBody(byName('UpCmdBuy'), constants, { shopIndex: 3, foo: 'bar' }, base);
  assert.deepEqual(Object.keys(body), ['head', 'shopIndex', 'clientContext', 'foo']);
  assert.equal(body.shopIndex, 3);
  assert.equal(body.clientContext, null, 'this.clientContext=null is a literal default');
  assert.equal(body.foo, 'bar');
  assert.equal('adBuy' in body, false);
  assert.equal('sdTargetData' in body, false);
});

test('a caller value replaces the literal default and the default array is not shared', () => {
  const cmd = byName('UpCmdHeartbeat');
  const someData = (body: RequestBody): unknown[] => body.someData as unknown[];
  const first = buildBody(cmd, constants, {}, base);
  someData(first).push(1);
  const second = buildBody(cmd, constants, {}, base);
  assert.deepEqual(someData(second), []);
  const third = buildBody(cmd, constants, { someData: [1, 2, 3] }, base);
  assert.deepEqual(someData(third), [1, 2, 3]);
  assert.deepEqual(Object.keys(third), ['head', 'someData', 'data1']);
});

test('data2 closes the head, after os', () => {
  const body = buildBody(byName('UpCmdIndex'), constants, {}, { ...base, data2: '' });
  assert.equal(Object.keys(body.head).at(-1), 'data2');
  assert.equal(JSON.stringify(body).endsWith('"os":"Android","data2":""}}'), true);
});

test('buildVersion can be overridden per request', () => {
  const body = buildBody(byName('UpCmdMaintainInfo'), constants, {}, { ...base, buildVersion: 13005 });
  assert.equal(body.head.cmdVersion, 13005);
});
