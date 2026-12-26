// `ProtocolClient`: what a request needs to be built, encrypted, sent and decrypted, with the two
// connections and the sequencing of `NetClientClover`. It does not know what any command means:
// which request opens the front connection, or what a heartbeat is, is for the feature layer.

import { EventEmitter } from 'node:events';
import {
  findCommand, isCatalog, loadCatalogSync, RELEASE_ZONE, zoneUrl,
  type Catalog, type Command, type Encrypt,
} from './catalog.ts';
import { decodeText, encryptBody, type NsCodec } from './codec.ts';
import { ServerClock } from './clock.ts';
import { ProtocolError, TransportError } from './errors.ts';
import { buildBody, type RequestBody, type RequestInput } from './request.ts';
import { isOk, parseResponse, type GameResponse } from './response.ts';
import { FrontSequence, LoginSequence } from './sequence.ts';
import { Session } from './session.ts';
import { http1Transport } from './transport-http1.ts';
import { fetchTransport, HTTP_TIMEOUT_MS, SerialQueue, type Fetch, type PostResult, type Transport } from './transport.ts';

/** The two connections of `NetClientClover`; both POST the same zone url. */
export type ChannelName = 'login' | 'front';

/** A command name, request class name or id. */
export type CommandKey = string | number;

export interface ProtocolClientOptions {
  ns: NsCodec;
  /** The catalog; default the one packaged with this package. */
  catalog?: Catalog | string | URL;
  /** Zone of `cfg_zone_data`; default 3, the release zone. Ignored when `url` is given. */
  zone?: number;
  /** Request url; default the session's url, else the zone's. */
  url?: string;
  session?: Session;
  /**
   * Send with a `Fetch` instead of the default transport. The default already is the Android
   * client's HTTP/TLS fingerprint (`http1Transport()`); this exists for tests and for code that
   * brings a `fetch` of its own.
   */
  fetch?: Fetch;
  /** Where the encrypted bodies go; default `http1Transport()`. */
  transport?: Transport;
  /** Request timeout; default 8000, `NetConstant.HTTP_TIMEOUT_SECS`. */
  timeoutMs?: number;
  /** `head.os`; default `"Android"`. */
  os?: string;
  /** `head.cmdVersion`; default the catalog's `buildVersion`. */
  buildVersion?: number;
  clock?: ServerClock;
}

export interface SendOptions {
  /** Resolve with the response instead of throwing `ProtocolError` when `head.state` is not 0. */
  allowFailure?: boolean;
  /** `head.data2`; only `UpCmdIndex`, `UpCmdPveGame1` and `UpCmdPveGameEnd` carry it. */
  data2?: string;
  /** `head.cmdVersion` for this request only. */
  buildVersion?: number;
  /** `head.timestamp` for this request only. */
  timestamp?: number;
}

/** A request as it goes over the wire. */
export interface PreparedRequest {
  cmd: Command;
  channel: ChannelName;
  /** `head.cmdSequence` */
  seq: number;
  url: string;
  body: RequestBody;
  /** `JSON.stringify(body)`, what gets encrypted */
  json: string;
  plain: Uint8Array;
  cipher: Uint8Array;
  encrypt: Encrypt;
  /** Local time when the request was built */
  startedAt: number;
}

export interface ResponseEvent {
  request: PreparedRequest;
  response: GameResponse;
  /** Decrypted response text */
  text: string;
  status: number;
  /** The encrypted response */
  bytes: Uint8Array;
  durationMs: number;
}

/** No response could be decoded: network failure, timeout, HTTP status outside 2xx–3xx, or `ns.d` failed. */
export interface ErrorEvent {
  request: PreparedRequest;
  error: Error;
  status?: number;
  bytes?: Uint8Array;
  durationMs: number;
}

export interface ProtocolEvents {
  request: (request: PreparedRequest) => void;
  response: (event: ResponseEvent) => void;
  error: (event: ErrorEvent) => void;
}

export interface LoginChannelApi {
  /** Send over the login connection: at once, `cmdSequence` 0. */
  send(cmd: CommandKey, input?: RequestInput, options?: SendOptions): Promise<GameResponse>;
}

export interface FrontChannelApi {
  readonly isOpen: boolean;
  /** Send the first request of the front connection, `cmdSequence` 0. It opens the connection. */
  open(cmd: CommandKey, input?: RequestInput, options?: SendOptions): Promise<GameResponse>;
  /** Send a later request, `cmdSequence` 1, 2, …, the same counter the heartbeat uses. */
  send(cmd: CommandKey, input?: RequestInput, options?: SendOptions): Promise<GameResponse>;
  /**
   * Treat the connection as opened by a handshake that this process did not send, so that `send()`
   * starts at 1. The client never does this — it always handshakes —; it is for tools that hold
   * `uid` and `sid` from elsewhere.
   */
  adopt(): void;
}

export class ProtocolClient {
  readonly catalog: Catalog;
  readonly session: Session;
  readonly clock: ServerClock;
  readonly zone: number;
  readonly os: string;
  readonly timeoutMs: number;
  readonly login: LoginChannelApi;
  readonly front: FrontChannelApi;

  #ns: NsCodec;
  #transport: Transport;
  #buildVersion: number;
  #url: string | undefined;
  #loginSeq = new LoginSequence();
  #frontSeq = new FrontSequence();
  #loginQueue = new SerialQueue();
  #frontQueue = new SerialQueue();
  #events = new EventEmitter();

  constructor(options: ProtocolClientOptions) {
    this.#ns = options.ns;
    this.catalog = isCatalog(options.catalog) ? options.catalog : loadCatalogSync(options.catalog);
    this.session = options.session ?? new Session();
    this.clock = options.clock ?? new ServerClock();
    this.#transport = options.transport
      ?? (options.fetch === undefined ? http1Transport() : fetchTransport(options.fetch));
    this.timeoutMs = options.timeoutMs ?? HTTP_TIMEOUT_MS;
    this.os = options.os ?? 'Android';
    this.#buildVersion = options.buildVersion ?? this.catalog.constants.buildVersion;
    this.zone = options.zone ?? RELEASE_ZONE;
    this.#url = options.url;
    this.login = {
      send: async (cmd, input, options) => this.send('login', cmd, input, options),
    };
    const frontSeq = this.#frontSeq;
    this.front = {
      get isOpen(): boolean {
        return frontSeq.isOpen;
      },
      open: async (cmd, input, options) => this.send('front', cmd, input, options, true),
      send: async (cmd, input, options) => this.send('front', cmd, input, options),
      adopt: () => {
        frontSeq.open();
      },
    };
  }

  /** The zone url every request is POSTed to. */
  get url(): string {
    return this.#url ?? this.session.url ?? zoneUrl(this.catalog, this.zone);
  }

  setUrl(url: string): void {
    this.#url = url;
  }

  /** `head.cmdVersion` of requests that do not override it. */
  get buildVersion(): number {
    return this.#buildVersion;
  }

  on<K extends keyof ProtocolEvents>(event: K, listener: ProtocolEvents[K]): () => void {
    this.#events.on(event, listener);
    return () => {
      this.#events.off(event, listener);
    };
  }

  /**
   * Send a command. The sequence number is taken when this is called, as `NetConnection.send` does,
   * and the request waits in its connection's queue for the one before it. An unknown command or a
   * request on a closed front connection throws synchronously; `login.send` / `front.*` reject instead.
   */
  send(
    channel: ChannelName,
    cmd: CommandKey,
    input?: RequestInput,
    options: SendOptions = {},
    handshake = false,
  ): Promise<GameResponse> {
    const seq = channel === 'login' ? this.#loginSeq.next()
      : handshake ? this.#frontSeq.open() : this.#frontSeq.next();
    const request = this.prepare(channel, cmd, input, options, seq);
    const queue = channel === 'login' ? this.#loginQueue : this.#frontQueue;
    return queue.add(() => this.perform(request, options));
  }

  /**
   * Build and encrypt a request without sending it or taking a sequence number: the sequence it
   * would get, 0 on the login connection and for the front connection's first request.
   */
  prepare(channel: ChannelName, cmd: CommandKey, input?: RequestInput, options: SendOptions = {}, seq?: number): PreparedRequest {
    const command = this.command(cmd);
    const startedAt = this.clock.localNow();
    const body = buildBody(command, this.catalog.constants, input, {
      seq: seq ?? (channel === 'login' ? this.#loginSeq.next() : this.#frontSeq.peek()),
      sid: this.session.sid,
      uid: this.session.uid,
      timestamp: options.timestamp ?? this.clock.currentTime,
      os: this.os,
      buildVersion: options.buildVersion ?? this.#buildVersion,
      data2: options.data2,
    });
    const json = JSON.stringify(body);
    const { plain, cipher } = encryptBody(this.#ns, command.encrypt, json);
    return {
      cmd: command, channel, seq: body.head.cmdSequence, url: this.url, body, json, plain, cipher,
      encrypt: command.encrypt, startedAt,
    };
  }

  /** Send a request built by `prepare()`, as it is: for a sequence number or timestamp of your choosing. */
  sendPrepared(request: PreparedRequest, options: SendOptions = {}): Promise<GameResponse> {
    const queue = request.channel === 'login' ? this.#loginQueue : this.#frontQueue;
    return queue.add(() => this.perform(request, options));
  }

  private command(key: CommandKey): Command {
    const cmd = findCommand(this.catalog, key, 'http');
    if (!cmd) throw new Error(`unknown HTTP command "${key}"`);
    return cmd;
  }

  private async perform(request: PreparedRequest, options: SendOptions): Promise<GameResponse> {
    this.emit('request', request);
    let result: PostResult;
    try {
      result = await this.#transport(request.url, request.cipher, this.timeoutMs);
    } catch (err) {
      const cause = err instanceof Error ? err : undefined;
      return this.fail(request, new TransportError(`network error: ${String(err)}`, { cause }));
    }
    // NetConnectionHttp accepts 200–399; anything else is a network error to the client
    if (result.status < 200 || result.status >= 400) {
      return this.fail(request, new TransportError(`HTTP ${result.status}`, { status: result.status }), result);
    }
    let response: GameResponse;
    let text: string;
    try {
      text = decodeText(this.#ns.d(result.bytes));
      response = parseResponse(text);
    } catch (err) {
      return this.fail(request, new TransportError(
        `cannot decode the ${result.bytes.length} byte response: ${String(err)}`, { status: result.status, cause: err }), result);
    }
    const durationMs = this.clock.localNow() - request.startedAt;
    this.clock.syncFromResponse(response.head.timestamp, request.startedAt, request.startedAt + durationMs);
    this.emit('response', { request, response, text, status: result.status, bytes: result.bytes, durationMs });
    if (!options.allowFailure && !isOk(response)) throw new ProtocolError(response, this.catalog.constants.errorCodes);
    return response;
  }

  private fail(request: PreparedRequest, error: Error, result?: PostResult): never {
    const durationMs = this.clock.localNow() - request.startedAt;
    this.emit('error', { request, error, status: result?.status, bytes: result?.bytes, durationMs });
    throw error;
  }

  private emit(event: 'request', payload: PreparedRequest): void;
  private emit(event: 'response', payload: ResponseEvent): void;
  private emit(event: 'error', payload: ErrorEvent): void;
  private emit(event: string, payload: unknown): void {
    for (const listener of this.#events.listeners(event)) {
      try {
        (listener as (payload: unknown) => void)(payload);
      } catch (err) {
        // a listener must not break the request it observes
        process.emitWarning(`@ltzj/protocol "${event}" listener threw: ${String(err)}`);
      }
    }
  }
}
