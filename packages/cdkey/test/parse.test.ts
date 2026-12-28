import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CdkeyError } from '../src/errors.ts';
import { parseCdkeys, parseEnvelope, parseExpiry } from '../src/parse.ts';
import { findCdkey } from '../src/select.ts';
import { FIXTURE, SOURCE } from './helpers.ts';

test('parseEnvelope: code 0 hands out the JS source', () => {
  assert.equal(parseEnvelope(FIXTURE), SOURCE);
});

test('parseEnvelope: anything else is RunJS saying no, or not the answer', () => {
  const project = (source: unknown) => JSON.stringify({ code: 0, data: { js: { source } } });
  const cases: [string, CdkeyError['kind'], number | undefined, RegExp][] = [
    [JSON.stringify({ code: 1, message: '项目不存在' }), 'source', 1, /项目不存在/],
    [JSON.stringify({ code: 2 }), 'source', 2, /code 2/],
    ['<!DOCTYPE html><html>RunJS</html>', 'parse', undefined, /not JSON/],
    [JSON.stringify({ code: '0', data: {} }), 'parse', undefined, /no code/],
    [JSON.stringify({ code: 0, data: { title: 'no js' } }), 'parse', undefined, /no JS source/],
    [project(''), 'parse', undefined, /no JS source/],
    [JSON.stringify({ code: 0, data: { js: { source: 3 } } }), 'parse', undefined, /no JS source/],
  ];
  for (const [text, kind, code, message] of cases) {
    assert.throws(
      () => parseEnvelope(text),
      (err: unknown) =>
        err instanceof CdkeyError && err.kind === kind && err.code === code && message.test(err.message),
    );
  }
});

test('parseExpiry: 永久, a date, and what cannot be read', () => {
  assert.deepEqual(parseExpiry('永久'), { permanent: true, text: '永久' });
  // 这一天按北京时间整体计算：2026/12/31 在 2027-01-01T00:00:00+08:00 结束
  assert.deepEqual(parseExpiry('2026/12/31'), {
    permanent: false,
    text: '2026/12/31',
    date: '2026-12-31',
    endsAt: Date.UTC(2026, 11, 31, 16),
  });
  // 各部分之间可用 `-` 和 `.`，可不补零，前后可有空白
  assert.equal(parseExpiry('2027-1-31')?.endsAt, Date.UTC(2027, 0, 31, 16));
  assert.equal(parseExpiry('2027.01.31')?.endsAt, Date.UTC(2027, 0, 31, 16));
  assert.equal(parseExpiry(' 2026/1/5 ')?.date, '2026-01-05');
  // 不存在的日期、其他写法、空值
  assert.deepEqual(parseExpiry('2026/02/30'), { permanent: false, text: '2026/02/30' });
  assert.deepEqual(parseExpiry('12月31日'), { permanent: false, text: '12月31日' });
  assert.deepEqual(parseExpiry(undefined), { permanent: false, text: '' });
  assert.deepEqual(parseExpiry(20261231), { permanent: false, text: '' });
});

test('parseCdkeys reads the list of 2026-12-26', () => {
  const document = parseCdkeys(SOURCE);
  assert.equal(document.codes.length, 26);
  assert.equal(document.updatedAt, '2026/12/26');
  assert.deepEqual(document.rewardKeys, ['钻石', '金币', '体力', '扫荡卡', '银钥匙', '金钥匙', '爆弹', '次级魔方']);
  assert.equal(document.pageUrl, 'https://runjs.work/projects/e73c35');
  assert.deepEqual(document.idList, []);

  const byCode = (code: string) => {
    const found = findCdkey(document.codes, code);
    assert.ok(found, code);
    return found;
  };
  // `r` 与 `rewardKeyMap` 对齐：填充的两个槽位是前两个
  assert.deepEqual(byCode('vip111'), {
    code: 'vip111',
    rewards: [
      { name: '钻石', amount: 20 },
      { name: '金币', amount: 2000 },
    ],
    expiry: { permanent: true, text: '永久' },
    isNew: false,
  });
  // 空槽位在各自位置被略过
  assert.deepEqual(byCode('vip222').rewards, [
    { name: '体力', amount: 50 },
    { name: '扫荡卡', amount: 10 },
  ]);
  assert.deepEqual(byCode('vip333').rewards, [
    { name: '银钥匙', amount: 10 },
    { name: '金钥匙', amount: 1 },
  ]);
  // 带日期和备注的兑换码
  assert.deepEqual(byCode('rBoMjEUS'), {
    code: 'rBoMjEUS',
    rewards: [
      { name: '钻石', amount: 166 },
      { name: '金币', amount: 6666 },
      { name: '体力', amount: 66 },
      { name: '扫荡卡', amount: 6 },
      { name: '银钥匙', amount: 6 },
      { name: '爆弹', amount: 6 },
      { name: '次级魔方', amount: 6 },
    ],
    expiry: { permanent: false, text: '2026/12/31', date: '2026-12-31', endsAt: Date.UTC(2026, 11, 31, 16) },
    note: '6烈火,6圣光,6灰烬,6小矿石',
    isNew: false,
  });
  // `n` 标记新增项；保留源数据的顺序
  assert.deepEqual(
    document.codes.filter((code) => code.isNew).map((code) => code.code),
    ['FFkCg5H7', 'ZikLZKIk', 'BZClRsVp'],
  );
  assert.equal(document.codes[0]?.code, 'vip111');
  assert.equal(document.codes.at(-1)?.code, 'BZClRsVp');
});

test('a row without the optional fields is still a code', () => {
  assert.deepEqual(parseCdkeys('{"data":[{"c":"a"}]}').codes, [
    { code: 'a', rewards: [], expiry: { permanent: false, text: '' }, isNew: false },
  ]);
});

test('rewards are read by slot, and kept as written when they are not numbers', () => {
  const { codes, rewardKeys } = parseCdkeys(
    JSON.stringify({
      rewardKeyMap: ['钻石', '金币', 3],
      data: [{ c: ' a1 ', r: [1, ' 2 ', null, '', '一套'] }],
    }),
  );
  assert.deepEqual(rewardKeys, ['钻石', '金币']);
  assert.equal(codes[0]?.code, 'a1', 'blanks around a code do not count');
  assert.deepEqual(codes[0]?.rewards, [
    { name: '钻石', amount: 1 },
    { name: '金币', amount: 2 },
    { name: '#4', amount: 0, text: '一套' },
  ]);
});

test('the note and the new mark', () => {
  const { codes } = parseCdkeys(
    JSON.stringify({
      data: [
        { c: 'a', t: 'x', n: 1 },
        { c: 'b', t: ' ', n: false },
      ],
    }),
  );
  assert.deepEqual(
    codes.map((code) => [code.note, code.isNew]),
    [
      ['x', true],
      [undefined, false],
    ],
  );
});

test('a row that is not a code is refused, saying which one', () => {
  for (const row of [{ r: ['1'] }, { c: '' }, { c: '  ' }, { c: 7 }, null, 'x']) {
    assert.throws(
      () => parseCdkeys(JSON.stringify({ data: [{ c: 'ok' }, row] })),
      (err: unknown) =>
        err instanceof CdkeyError && err.kind === 'parse' && err.message === 'data[1] has no code ("c")',
    );
  }
});

test('the other fields fall back when they are not there', () => {
  const bare = { codes: [], updatedAt: '', rewardKeys: [], pageUrl: '', idList: [] };
  assert.deepEqual(parseCdkeys('{"data":[]}'), bare);
  assert.deepEqual(parseCdkeys('{"data":[],"updateTime":1,"rewardKeyMap":"x","url":null,"IDList":{"a":1}}'), bare);
  assert.deepEqual(parseCdkeys('{"data":[],"IDList":["x"]}'), { ...bare, idList: ['x'] });
  assert.throws(() => parseCdkeys('[]'), /not an object/);
});
