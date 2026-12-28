// `ProtocolClient`：构建、加密、发送和解密请求所需的一切，包含 `NetClientClover` 的两条
// 连接和序号机制。它不知道任何命令的含义：哪个请求打开前置连接，或者什么是心跳，
// 都交由功能层决定。

import { EventEmitter } from 'node:events';
import {
  findCommand,
  isCatalog,
  loadCatalogSync,
  RELEASE_ZONE,
  zoneUrl,
  type Catalog,
  type Command,
  type Encrypt,
} from './catalog.ts';
import { decodeText, encryptBody, type NsCodec } from './codec.ts';
import { ServerClock } from './clock.ts';
import { ProtocolError, TransportError } from './errors.ts';
import { buildBody, type RequestBody, type RequestInput } from './request.ts';
import { isOk, parseResponse, type GameResponse } from './response.ts';
import { FrontSequence, LoginSequence } from './sequence.ts';
import { Session } from './session.ts';
import { http1Transport } from './transport-http1.ts';
import {
  fetchTransport,
  HTTP_TIMEOUT_MS,
  SerialQueue,
  type Fetch,
  type PostResult,
  type Transport,
} from './transport.ts';

/** `NetClientClover` 的两条连接；两者都 POST 到同一个区服 url。 */
export type ChannelName = 'login' | 'front';

/** 命令名称、请求类名或 id。 */
export type CommandKey = string | number;

export interface ProtocolClientOptions {
  ns: NsCodec;
  /** 命令目录；默认为随本包打包的那份。 */
  catalog?: Catalog | string | URL;
  /** `cfg_zone_data` 中的区服；默认为 3，即正式区服。指定 `url` 时忽略此项。 */
  zone?: number;
  /** 请求 url；默认为会话的 url，否则使用区服的 url。 */
  url?: string;
  session?: Session;
  /**
   * 使用 `Fetch` 而非默认传输发送。默认传输本身就已经是 Android 客户端的
   * HTTP/TLS 指纹（`http1Transport()`）；此项用于测试，以及自带 `fetch` 的
   * 代码。
   */
  fetch?: Fetch;
  /** 加密后请求体的发送方式；默认为 `http1Transport()`。 */
  transport?: Transport;
  /** 请求超时；默认 8000，即 `NetConstant.HTTP_TIMEOUT_SECS`。 */
  timeoutMs?: number;
  /** `head.os`；默认为 `"Android"`。 */
  os?: string;
  /** `head.cmdVersion`；默认为目录中的 `buildVersion`。 */
  buildVersion?: number;
  clock?: ServerClock;
}

export interface SendOptions {
  /** 当 `head.state` 不为 0 时，以响应 resolve 而不是抛出 `ProtocolError`。 */
  allowFailure?: boolean;
  /** `head.data2`；只有 `UpCmdIndex`、`UpCmdPveGame1` 和 `UpCmdPveGameEnd` 会携带它。 */
  data2?: string;
  /** 仅用于本次请求的 `head.cmdVersion`。 */
  buildVersion?: number;
  /** 仅用于本次请求的 `head.timestamp`。 */
  timestamp?: number;
}

/** 实际在网络上传输的请求。 */
export interface PreparedRequest {
  cmd: Command;
  channel: ChannelName;
  /** `head.cmdSequence` */
  seq: number;
  url: string;
  body: RequestBody;
  /** `JSON.stringify(body)`，即被加密的内容 */
  json: string;
  plain: Uint8Array;
  cipher: Uint8Array;
  encrypt: Encrypt;
  /** 构建请求时的本地时间 */
  startedAt: number;
}

export interface ResponseEvent {
  request: PreparedRequest;
  response: GameResponse;
  /** 解密后的响应文本 */
  text: string;
  status: number;
  /** 加密的响应 */
  bytes: Uint8Array;
  durationMs: number;
}

/** 无法解码任何响应：网络失败、超时、HTTP 状态不在 2xx–3xx，或 `ns.d` 失败。 */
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
  /** 经登录连接发送：立即发送，`cmdSequence` 为 0。 */
  send(cmd: CommandKey, input?: RequestInput, options?: SendOptions): Promise<GameResponse>;
}

/** `UpCmdMultiRequest` 内批量发送中的一个请求。 */
export interface BatchItem {
  cmd: CommandKey;
  input?: RequestInput;
  /** 每个请求各自的 `head.timestamp` / `head.cmdVersion` / `head.data2`；省略时使用批量选项。 */
  options?: SendOptions;
}

/** 批量请求中的子请求，以及服务器为其返回的响应（如果有）。 */
export interface BatchChild {
  cmd: Command;
  /** 子请求在外层批量请求中的 `head.cmdSequence`。 */
  seq: number;
  body: RequestBody;
  /** `JSON.stringify(body)` */
  json: string;
  /** 子请求的 `DownCmd` 响应，带有自己的 `head`；服务器未提供时为 undefined。 */
  response?: GameResponse;
}

export interface BatchResult {
  /** 外层的 `UpCmdMultiRequest`。 */
  request: PreparedRequest;
  /** 外层的 `DownCmdMultiRequest`。 */
  response: GameResponse;
  /** 按请求顺序排列的子请求，其响应按位置和 `cmdId` 匹配。 */
  children: BatchChild[];
}

export interface FrontChannelApi {
  readonly isOpen: boolean;
  /** 发送前置连接的第一个请求，`cmdSequence` 为 0。它会打开连接。 */
  open(cmd: CommandKey, input?: RequestInput, options?: SendOptions): Promise<GameResponse>;
  /** 发送后续请求，`cmdSequence` 为 1、2、…，与心跳使用同一个计数器。 */
  send(cmd: CommandKey, input?: RequestInput, options?: SendOptions): Promise<GameResponse>;
  /**
   * 在一次 `UpCmdMultiRequest` 中发送多个请求，与客户端主页的做法相同
   * （`NetConnectionCloverFront.startRecordBatchRequests` / `finishRecordBatchRequests`）：每个子请求
   * 各自占用连续的 `cmdSequence`，并作为完整请求体放入 `requests`，随后外层请求占用下一个编号。
   * 失败的子请求（`head.success` 为 false）会放入 `children` 返回，而不会抛出；
   * 本次调用是否 reject 由外层请求的 `head` 决定。
   */
  batch(items: readonly BatchItem[], options?: SendOptions): Promise<BatchResult>;
  /**
   * 将连接视为已由本进程未发送的握手打开，使 `send()` 从 1 开始。
   * 客户端自身从不这样做——它总会执行握手——此项供持有别处所得
   * `uid` 和 `sid` 的工具使用。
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
    this.#transport =
      options.transport ?? (options.fetch === undefined ? http1Transport() : fetchTransport(options.fetch));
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
      batch: async (items, options) => this.batchFront(items, options ?? {}),
      adopt: () => {
        frontSeq.open();
      },
    };
  }

  /** 所有请求 POST 到的区服 url。 */
  get url(): string {
    return this.#url ?? this.session.url ?? zoneUrl(this.catalog, this.zone);
  }

  setUrl(url: string): void {
    this.#url = url;
  }

  /** 未覆盖此项的请求所使用的 `head.cmdVersion`。 */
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
   * 发送命令。与 `NetConnection.send` 一样，序号在调用时即被占用，请求会在其连接的
   * 队列中等待前一个请求。未知命令，或在已关闭的前置连接上发送请求，会同步抛出；
   * `login.send` / `front.*` 则会以 reject 返回。
   */
  send(
    channel: ChannelName,
    cmd: CommandKey,
    input?: RequestInput,
    options: SendOptions = {},
    handshake = false,
  ): Promise<GameResponse> {
    const seq = channel === 'login' ? this.#loginSeq.next() : handshake ? this.#frontSeq.open() : this.#frontSeq.next();
    const request = this.prepare(channel, cmd, input, options, seq);
    const queue = channel === 'login' ? this.#loginQueue : this.#frontQueue;
    return queue.add(() => this.perform(request, options));
  }

  /**
   * 构建并加密请求，但不发送、也不占用序号：返回的序号是它本应获得的序号，在登录连接上以及
   * 前置连接的第一个请求均为 0。
   */
  prepare(
    channel: ChannelName,
    cmd: CommandKey,
    input?: RequestInput,
    options: SendOptions = {},
    seq?: number,
  ): PreparedRequest {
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
      cmd: command,
      channel,
      seq: body.head.cmdSequence,
      url: this.url,
      body,
      json,
      plain,
      cipher,
      encrypt: command.encrypt,
      startedAt,
    };
  }

  /** 按原样发送由 `prepare()` 构建的请求：用于自选序号或时间戳的场景。 */
  sendPrepared(request: PreparedRequest, options: SendOptions = {}): Promise<GameResponse> {
    const queue = request.channel === 'login' ? this.#loginQueue : this.#frontQueue;
    return queue.add(() => this.perform(request, options));
  }

  private command(key: CommandKey): Command {
    const cmd = findCommand(this.catalog, key, 'http');
    if (!cmd) throw new Error(`unknown HTTP command "${key}"`);
    return cmd;
  }

  /**
   * 构建一个 `UpCmdMultiRequest` 并加入队列。子请求与外层请求的序号按调用顺序同步占用，
   * 与 `NetConnection.send` 对每个已记录子请求及外层请求的做法一致
   * （`finishRecordBatchRequests` 会赋值 `++requestSequence`）。
   */
  private batchFront(items: readonly BatchItem[], options: SendOptions): Promise<BatchResult> {
    const outerCmd = this.command('UpCmdMultiRequest');
    // 在占用序号之前先解析所有子命令，这样拼写错误不会影响计数器
    const commands = items.map((item) => this.command(item.cmd));
    const startedAt = this.clock.localNow();
    const timestamp = options.timestamp ?? this.clock.currentTime;
    const children: BatchChild[] = commands.map((command, index) => {
      const item = items[index]!;
      const itemOptions = item.options;
      const body = buildBody(command, this.catalog.constants, item.input, {
        seq: this.#frontSeq.next(),
        sid: this.session.sid,
        uid: this.session.uid,
        timestamp: itemOptions?.timestamp ?? timestamp,
        os: this.os,
        buildVersion: itemOptions?.buildVersion ?? options.buildVersion ?? this.#buildVersion,
        data2: itemOptions?.data2,
      });
      return { cmd: command, seq: body.head.cmdSequence, body, json: JSON.stringify(body) };
    });
    const seq = this.#frontSeq.next();
    const body = buildBody(
      outerCmd,
      this.catalog.constants,
      { requests: children.map((child) => child.body) },
      {
        seq,
        sid: this.session.sid,
        uid: this.session.uid,
        timestamp,
        os: this.os,
        buildVersion: options.buildVersion ?? this.#buildVersion,
        data2: options.data2,
      },
    );
    const json = JSON.stringify(body);
    const { plain, cipher } = encryptBody(this.#ns, outerCmd.encrypt, json);
    const request: PreparedRequest = {
      cmd: outerCmd,
      channel: 'front',
      seq: body.head.cmdSequence,
      url: this.url,
      body,
      json,
      plain,
      cipher,
      encrypt: outerCmd.encrypt,
      startedAt,
    };
    return this.#frontQueue.add(() => this.performBatch(request, children, options));
  }

  private async performBatch(
    request: PreparedRequest,
    children: BatchChild[],
    options: SendOptions,
  ): Promise<BatchResult> {
    const response = await this.perform(request, options);
    const rawEntries = (response as unknown as { responses?: unknown }).responses;
    const entries = Array.isArray(rawEntries) ? rawEntries : [];
    const matched = new Set<number>();
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index];
      if (entry === null || typeof entry !== 'object') continue;
      const { cmdId: rawCmdId, data: rawData } = entry as { cmdId?: unknown; data?: unknown };
      const cmdId = Number(rawCmdId);
      if (!Number.isFinite(cmdId)) continue;
      // 客户端先查看同一位置，再按 cmdId 搜索；允许重复（主页批量中有两个
      // UpCmdRelationshipInfo）
      let target = -1;
      if (children[index]?.cmd.id === cmdId && !matched.has(index)) target = index;
      else target = children.findIndex((child, childIndex) => !matched.has(childIndex) && child.cmd.id === cmdId);
      if (target < 0) target = children.findIndex((child) => child.cmd.id === cmdId);
      if (target < 0) continue;
      let data = rawData;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data) as unknown;
        } catch {
          continue;
        }
      }
      if (data === null || typeof data !== 'object' || Array.isArray(data)) continue;
      children[target]!.response = data as GameResponse;
      matched.add(target);
    }
    return { request, response, children };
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
    // NetConnectionHttp 接受 200–399；其他状态对客户端而言都是网络错误
    if (result.status < 200 || result.status >= 400) {
      return this.fail(request, new TransportError(`HTTP ${result.status}`, { status: result.status }), result);
    }
    let response: GameResponse;
    let text: string;
    try {
      text = decodeText(this.#ns.d(result.bytes));
      response = parseResponse(text);
    } catch (err) {
      return this.fail(
        request,
        new TransportError(`cannot decode the ${result.bytes.length} byte response: ${String(err)}`, {
          status: result.status,
          cause: err,
        }),
        result,
      );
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
        // 监听器不能破坏它所观察的请求
        process.emitWarning(`@ltzj/protocol "${event}" listener threw: ${String(err)}`);
      }
    }
  }
}
