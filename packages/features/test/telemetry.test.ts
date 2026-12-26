import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BATTLE_EVENT, classSignature, createLogger, Features, memorySink, SIGNATURE_CODES, Telemetry,
} from '../src/index.ts';
import { ProtocolClient } from '@ltzj/protocol';
import { stubFetch, stubNs, okResponse, responseBytes } from './helpers.ts';

const decoder = new TextDecoder();

interface Recorded {
  fn: 'ga' | 'fp' | 'gs';
  code?: number;
  value?: number;
  mode?: number;
  text?: string;
}

/** The stub `ns` plus the three telemetry exports, recording what they got. */
function recordingNs(): { ns: ReturnType<typeof stubNs> & Record<string, unknown>; calls: Recorded[] } {
  const calls: Recorded[] = [];
  const ns = stubNs() as ReturnType<typeof stubNs> & Record<string, unknown>;
  ns.ga = (code: number, value: number) => calls.push({ fn: 'ga', code, value });
  ns.fp = (code: number, value: number) => calls.push({ fn: 'fp', code, value });
  ns.gs = (bytes: Uint8Array, mode: number) => calls.push({ fn: 'gs', mode, text: decoder.decode(bytes) });
  return { ns, calls };
}

/** A literal transcription of `CommonUtilsImpl.getSign` from the bundle, `n &= n` and all. */
function getSignFromBundle(cls: { prototype: object }): number {
  const descriptors = Object.getOwnPropertyDescriptors(cls.prototype);
  let n = 0;
  function feed(text: string): void {
    for (let t = 0; t < text.length; t += 1) {
      const a = text.charCodeAt(t);
      n = (n << 5) - n + a;
      // eslint-disable-next-line no-self-assign -- what the bundle does: only forces 32 bits
      n &= n;
    }
  }
  for (const [, d] of Object.entries(descriptors)) {
    if (d.get) feed(d.get.toString());
    if (d.set) feed(d.set.toString());
    if (d.value && typeof d.value === 'function') feed(d.value.toString());
  }
  return n;
}

test('classSignature agrees with the client algorithm', () => {
  class Foo {
    get hp() { return 1; }
    set hp(v: number) { void v; }
    update(dt: number) { return dt; }
  }
  class Bar extends Foo { hit(d: number) { return d; } }
  class Empty {}
  for (const cls of [Foo, Bar, Empty]) {
    assert.equal(classSignature(cls.prototype), getSignFromBundle(cls), cls.name);
  }
  // Long enough to wrap past 32 bits, where the two ways of forcing int32 could differ.
  class Big {
    a() { return 'x'.repeat(40); }
    b() { return 'y'.repeat(40); }
  }
  assert.equal(classSignature(Big.prototype), getSignFromBundle(Big));
  const hash = classSignature(Big.prototype);
  assert.ok(Number.isInteger(hash) && hash >= -(2 ** 31) && hash < 2 ** 31);
});

test('classSignature notices a rewritten method and ignores data properties', () => {
  class Before { hit() { return 1; } }
  class After { hit() { return 2; } }
  assert.notEqual(classSignature(Before.prototype), classSignature(After.prototype));
  // A property whose value is not a function is not part of the hash.
  class Holder { hit() { return 1; } }
  const before = classSignature(Holder.prototype);
  Object.defineProperty(Holder.prototype, 'speed', { value: 10, writable: true });
  assert.equal(classSignature(Holder.prototype), before);
  for (const value of [before, classSignature(After.prototype)]) {
    assert.ok(Number.isInteger(value) && value >= -(2 ** 31) && value < 2 ** 31);
  }
});

test('ga / fp / gs reach the wasm and are counted', () => {
  const log = createLogger({ level: 'debug', sinks: [memorySink()] });
  const { ns, calls } = recordingNs();
  const telemetry = new Telemetry(ns, log);
  telemetry.event('bomb');
  telemetry.event('state', 5);
  telemetry.fp(10001, 42);
  telemetry.gs({ score: 7 }, 2);
  assert.deepEqual(calls, [
    { fn: 'ga', code: 3, value: 0 },
    { fn: 'ga', code: 0, value: 5 },
    { fn: 'fp', code: 10001, value: 42 },
    { fn: 'gs', mode: 2, text: '{"score":7}' },
  ]);
  assert.deepEqual(telemetry.calls, { ga: 2, fp: 1, gs: 1 });
  assert.deepEqual(Object.values(BATTLE_EVENT).sort(), [0, 1, 2, 3, 5, 6, 7]);
});

test('registerSignatures feeds codes 10001… into the chosen registry', () => {
  const { ns, calls } = recordingNs();
  const telemetry = new Telemetry(ns, createLogger({ sinks: [memorySink()] }));
  telemetry.registerSignatures('ga', [11, 22, 33]);
  telemetry.registerSignatures('fp', [44]);
  assert.deepEqual(calls, [
    { fn: 'ga', code: 10001, value: 11 },
    { fn: 'ga', code: 10002, value: 22 },
    { fn: 'ga', code: 10003, value: 33 },
    { fn: 'fp', code: 10001, value: 44 },
  ]);
  assert.throws(() => telemetry.registerSignatures('ga', new Array(SIGNATURE_CODES.count + 1).fill(0)), /23 signatures/);
});

test('a ns without the exports says so instead of failing obscurely', () => {
  const telemetry = new Telemetry(stubNs(), createLogger({ sinks: [memorySink()] }));
  assert.throws(() => telemetry.ga(0, 0), /has no ga\(\)/);
  assert.throws(() => telemetry.gs('{}', 0), /has no gs\(\)/);
  assert.equal(telemetry.calls.ga, 0);
});

test('Features exposes the telemetry built from its ns', async () => {
  const { ns, calls } = recordingNs();
  const { fetch } = stubFetch(() => responseBytes(okResponse(1016)));
  const features = new Features({ protocol: new ProtocolClient({ ns, fetch }), ns, heartbeat: false });
  features.telemetry.event('revive');
  features.telemetry.gs('{"a":1}', 0);
  assert.deepEqual(calls, [{ fn: 'ga', code: 5, value: 0 }, { fn: 'gs', mode: 0, text: '{"a":1}' }]);
  assert.deepEqual(features.telemetry.calls, { ga: 1, fp: 0, gs: 1 });
});
