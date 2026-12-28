import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCatalogSync } from '../src/catalog.ts';
import { ProtocolClient } from '../src/client.ts';
import { ProtocolError } from '../src/errors.ts';
import { command, okResponse, requestJson, responseBytes, stubFetch, stubNs } from './helpers.ts';

const catalog = loadCatalogSync();
const headOf = (json: Record<string, unknown>): Record<string, unknown> => json.head as Record<string, unknown>;

test('front.batch wraps full child requests in one UpCmdMultiRequest and consumes every sequence number', async () => {
  const ns = stubNs();
  const { fetch, sent } = stubFetch((_, index) => {
    if (index > 0) return responseBytes(okResponse(1003));
    assert.equal(index, 0, 'the whole batch is one HTTP request');
    return responseBytes(
      okResponse(1300, {
        responses: [
          { cmdId: 86, data: okResponse(1086, { bonus: [] }) },
          { cmdId: 192, data: okResponse(1192, { friends: [1] }) },
          { cmdId: 192, data: okResponse(1192, { applies: [2] }) },
          { cmdId: 63, data: okResponse(1063, { freeTime: 1 }) },
        ],
      }),
    );
  });
  const client = new ProtocolClient({ ns, catalog, fetch });
  await client.front.open('UpCmdLogin', { openId: 'o' });
  sent.length = 0;
  ns.sent.length = 0;

  const result = await client.front.batch([
    { cmd: 'UpCmdIdleBonusInfo' },
    { cmd: 'UpCmdRelationshipInfo', input: { type: 1 } },
    { cmd: 'UpCmdRelationshipInfo', input: { type: 2 } },
    { cmd: 'UpCmdTurnTableShow', input: { isRefresh: false } },
  ]);

  assert.equal(sent.length, 1);
  assert.equal(ns.sent.length, 1, 'only the outer request is encrypted; children stay JSON in requests');
  const outer = requestJson(sent[0]!);
  assert.equal(headOf(outer).cmdId, 300);
  assert.equal(headOf(outer).cmdSequence, 5, 'four children then the outer request');
  const children = outer.requests as Array<Record<string, unknown>>;
  assert.deepEqual(
    children.map((child) => headOf(child).cmdId),
    [86, 192, 192, 63],
  );
  assert.deepEqual(
    children.map((child) => headOf(child).cmdSequence),
    [1, 2, 3, 4],
  );
  assert.deepEqual(children[1]!, { head: children[1]!.head, type: 1 });
  assert.deepEqual(children[2]!, { head: children[2]!.head, type: 2 });
  assert.deepEqual(children[3]!, { head: children[3]!.head, isRefresh: false });
  assert.equal(result.request.cmd.name, 'UpCmdMultiRequest');
  assert.equal(result.request.seq, 5);
  assert.equal(result.response.head.cmdId, 1300);
  assert.deepEqual(
    result.children.map((child) => [child.cmd.name, child.seq]),
    [
      ['UpCmdIdleBonusInfo', 1],
      ['UpCmdRelationshipInfo', 2],
      ['UpCmdRelationshipInfo', 3],
      ['UpCmdTurnTableShow', 4],
    ],
  );
  assert.deepEqual(
    result.children.map(
      (child) =>
        child.response?.bonus ?? child.response?.friends ?? child.response?.applies ?? child.response?.freeTime,
    ),
    [[], [1], [2], 1],
  );

  // 计数器在子请求和外部请求之后继续递增
  await client.front.send('UpCmdIndex');
  assert.equal(headOf(requestJson(sent[1]!)).cmdSequence, 6);
});

test('front.batch matches responses by position or cmdId, including repeated child commands', async () => {
  const responses = [
    { cmdId: 63, data: okResponse(1063, { freeTime: 3 }) },
    { cmdId: 192, data: okResponse(1192, { n: 1 }) },
    { cmdId: 192, data: okResponse(1192, { n: 2 }) },
    { cmdId: 86, data: okResponse(1086, { bonus: [] }) },
  ];
  const { fetch } = stubFetch(() => responseBytes(okResponse(1300, { responses })));
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch });
  client.front.adopt();
  const result = await client.front.batch([
    { cmd: 'UpCmdIdleBonusInfo' },
    { cmd: 'UpCmdRelationshipInfo', input: { type: 1 } },
    { cmd: 'UpCmdRelationshipInfo', input: { type: 2 } },
    { cmd: 'UpCmdTurnTableShow', input: { isRefresh: false } },
  ]);
  assert.deepEqual(result.children[0]?.response?.bonus, []);
  assert.equal(result.children[1]?.response?.n, 1);
  assert.equal(result.children[2]?.response?.n, 2);
  assert.equal(result.children[3]?.response?.freeTime, 3);
});

test('front.batch leaves a failed child in children and lets the outer response decide rejection', async () => {
  const { fetch } = stubFetch((_, index) =>
    responseBytes(
      index === 0
        ? okResponse(1300, {
            responses: [{ cmdId: 86, data: okResponse(1086, {}, { success: false, state: 172, msg: '功能尚未解锁' }) }],
          })
        : okResponse(1001, {}, { success: false, state: 29, msg: '客户端版本过低' }),
    ),
  );
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch });
  client.front.adopt();

  const childFailed = await client.front.batch([{ cmd: 'UpCmdIdleBonusInfo' }]);
  assert.equal(childFailed.response.head.success, true);
  assert.equal(childFailed.children[0]?.response?.head.success, false);
  assert.equal(childFailed.children[0]?.response?.head.state, 172);

  await assert.rejects(client.front.batch([{ cmd: 'UpCmdIdleBonusInfo' }], { allowFailure: false }), ProtocolError);
  const outerFailed = await client.front.batch([{ cmd: 'UpCmdIdleBonusInfo' }], { allowFailure: true });
  assert.equal(outerFailed.response.head.state, 29);
  assert.equal(outerFailed.children[0]?.response, undefined);
});

test('front.batch before the handshake rejects and takes no sequence number', async () => {
  const { fetch, sent } = stubFetch(() => responseBytes(okResponse(1003)));
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch });
  await assert.rejects(client.front.batch([{ cmd: 'UpCmdIdleBonusInfo' }]), /front connection is not open/);
  assert.equal(sent.length, 0);
  // 含未知命令的批量请求同样会拒绝，且不会为后续握手消耗序号
  await client.front.open('UpCmdLogin', { openId: 'o' });
  await assert.rejects(
    client.front.batch([{ cmd: 'UpCmdIdleBonusInfo' }, { cmd: 'UpCmdNope' }]),
    /unknown HTTP command/,
  );
  await client.front.send('UpCmdIndex');
  assert.equal(headOf(requestJson(sent[1]!)).cmdSequence, 1, 'only the handshake and UpCmdIndex used the counter');
});

test('front.batch child head fields match the client request builder', async () => {
  const idle = command(catalog, 'UpCmdIdleBonusInfo');
  const { fetch, sent } = stubFetch(() => responseBytes(okResponse(1300, { responses: [] })));
  const now = 1_700_000_000_000;
  const client = new ProtocolClient({ ns: stubNs(), catalog, fetch });
  client.front.adopt();
  const result = await client.front.batch(
    [
      { cmd: 'UpCmdIdleBonusInfo' },
      { cmd: 'UpCmdMultiTowerInfo', input: { stageType: 13 } },
      { cmd: 'UpCmdRefreshShopInfo', input: { shopType: 1 } },
    ],
    { timestamp: now },
  );
  const outer = requestJson(sent[0]!);
  const children = outer.requests as Array<Record<string, unknown>>;
  const firstHead = headOf(children[0]!);
  assert.equal(firstHead.cmdVersion, catalog.constants.buildVersion);
  assert.equal(firstHead.timestamp, now);
  assert.equal(firstHead.os, 'Android');
  assert.equal(firstHead.sid, '');
  assert.equal(firstHead.uid, '');
  assert.equal(firstHead.cmdId, idle.id);
  assert.deepEqual(children[1]!, { head: children[1]!.head, protocolId: 402, stageType: 13 });
  assert.deepEqual(children[2]!, { head: children[2]!.head, protocolId: 501, shopType: 1 });
  assert.equal(result.children.length, 3);
});
