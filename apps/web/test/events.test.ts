import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventBus } from '../server/events.ts';

test('EventBus: publish reaches every subscriber once, with ids that only go up', () => {
  const bus = new EventBus();
  const seen: string[] = [];
  const other: string[] = [];
  const stop = bus.subscribe((event) => seen.push(`${event.kind}#${event.id}`));
  bus.subscribe((event) => other.push(event.kind));
  assert.equal(bus.listenerCount, 2);
  const first = bus.publish('request', { status: 200 });
  const second = bus.publish<EchoData>('echo', { message: 'hi' });
  assert.equal(first.id, 1);
  assert.equal(second.data.message, 'hi');
  assert.deepEqual(seen, ['request#1', 'echo#2']);
  assert.deepEqual(other, ['request', 'echo']);
  stop();
  assert.equal(bus.listenerCount, 1, 'stopping takes the listener out');
  bus.publish('echo', { message: 'again' });
  assert.deepEqual(seen, ['request#1', 'echo#2']);
  assert.equal(other.length, 3);
  assert.deepEqual(
    bus.pastEvents().map((event) => event.id),
    [1, 2, 3],
  );
  assert.ok(
    bus.pastEvents().every((event) => event.at > 0),
    'each event carries its time',
  );
});

interface EchoData {
  message: string;
}

test('EventBus: a new subscriber is given the past, from after the id it has already seen', () => {
  const bus = new EventBus({ history: 3 });
  for (const letter of ['a', 'b', 'c', 'd']) bus.publish('request', letter);
  assert.deepEqual(
    bus.pastEvents().map((event) => event.data),
    ['b', 'c', 'd'],
    'only the last three are kept',
  );

  const fresh: string[] = [];
  bus.subscribe((event) => fresh.push(event.data as string));
  assert.deepEqual(fresh, ['b', 'c', 'd']);

  const reconnected: string[] = [];
  bus.subscribe((event) => reconnected.push(event.data as string), 3);
  assert.deepEqual(reconnected, ['d'], 'Last-Event-ID 3: only what came after it');

  const upToDate: string[] = [];
  bus.subscribe((event) => upToDate.push(event.data as string), 4);
  assert.deepEqual(upToDate, []);
});

test('EventBus: onUserPresence fires when a user first connects and when their last stream closes', () => {
  const bus = new EventBus();
  const seen: Array<[number, boolean]> = [];
  const offPresence = bus.onUserPresence((userId, online) => seen.push([userId, online]));
  const anon = bus.subscribe(() => undefined);
  assert.deepEqual(seen, [], 'anonymous streams are not presence');
  const offA = bus.subscribe(() => undefined, 0, 7);
  const offB = bus.subscribe(() => undefined, 0, 7);
  assert.deepEqual(seen, [[7, true]], 'the first stream of a user is a connect');
  offA();
  assert.deepEqual(seen, [[7, true]], 'one of two streams closing is not a disconnect');
  offB();
  assert.deepEqual(
    seen,
    [
      [7, true],
      [7, false],
    ],
    'the last stream closing is a disconnect',
  );
  anon();
  assert.equal(bus.listenerCount, 0);
  offPresence();
});

test('EventBus: a listener that stops itself while an event is given out gets no more', () => {
  const bus = new EventBus();
  const seen: string[] = [];
  const stop = bus.subscribe((event) => {
    seen.push(String(event.data));
    stop();
  });
  assert.deepEqual(seen, []);
  bus.publish('request', 'one'); // 已经投递，随后监听器把自己取消了
  bus.publish('request', 'two');
  assert.deepEqual(seen, ['one']);
  assert.equal(bus.listenerCount, 0);
});

test('EventBus: ownerId tags a user event and a filter scopes a stream to that user', () => {
  const bus = new EventBus();
  const all: string[] = [];
  const mine: string[] = [];
  bus.subscribe((event) => all.push(`${event.kind}:${event.ownerId ?? '-'}`));
  bus.subscribe(
    (event) => mine.push(event.kind),
    0,
    undefined,
    (event) => event.ownerId === 7,
  );
  const global = bus.publish('request', {});
  const other = bus.publish('qr', {}, { ownerId: 8 });
  const own = bus.publish('account', {}, { ownerId: 7 });
  assert.equal(global.ownerId, undefined, 'global events carry no owner');
  assert.equal(other.ownerId, 8);
  assert.equal(own.ownerId, 7);
  assert.deepEqual(all, ['request:-', 'qr:8', 'account:7']);
  assert.deepEqual(mine, ['account'], 'the filtered stream only sees its owner');

  const past: string[] = [];
  bus.subscribe(
    (event) => past.push(event.kind),
    0,
    undefined,
    (event) => event.ownerId === 8,
  );
  assert.deepEqual(past, ['qr'], 'the kept history is filtered too');
});
