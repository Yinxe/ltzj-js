// Everything a command needs, built from the flags: the logger, the ns wasm, the protocol client,
// the feature layer and the session file.

import path from 'node:path';
import {
  consoleSink, createLogger, Features, fileSink, mask, noRedact, parseLogLevel, redact,
  type Logger, type SinkEntry,
} from '@ltzj/features';
import { loadNs, type Ns } from '@ltzj/ns';
import { ProtocolClient, Session } from '@ltzj/protocol';
import { DEVICE_ID_FILE } from '@ltzj/wechat-qr';
import { has, numberFlag, text, type Args } from './args.ts';

/** In the working directory; git-ignored in this repository. It holds `uid`, `sid` and `openId`. */
export const DEFAULT_SESSION_FILE = '.ltzj-session.json';

export interface Context {
  args: Args;
  flags: Args['flags'];
  log: Logger;
  ns: Ns;
  protocol: ProtocolClient;
  features: Features;
  session: Session;
  sessionFile: string | undefined;
  /** Next to the session file: the UG SDK's `ug_device_id`, made on first use. Nothing is kept with `--no-state`. */
  deviceIdFile: string | undefined;
  /** One line on stderr; silent with `--quiet`. */
  note(message: string): void;
  /** Masks a credential for the status lines; as is with `--no-redact`. */
  mask(value: string): string;
  saveSession(): void;
}

export async function buildContext(args: Args): Promise<Context> {
  const { flags } = args;
  let level = parseLogLevel(text(flags, 'log-level') ?? 'info');
  if (level === undefined) throw new Error(`unknown log level "${text(flags, 'log-level')}": trace, debug, info, warn, error or silent`);
  if (has(flags, 'quiet')) level = 'silent';
  if (has(flags, 'verbose')) level = 'debug';
  const sinks: SinkEntry[] = [{ sink: consoleSink({ stream: process.stderr }), level }];
  const logFile = text(flags, 'log');
  if (logFile !== undefined) sinks.push({ sink: fileSink(logFile), level: 'debug' });

  const log = createLogger({ sinks, redactor: has(flags, 'no-redact') ? noRedact : redact });
  const ns = await loadNs(text(flags, 'wasm'));
  const sessionFile = has(flags, 'no-state')
    ? undefined
    : path.resolve(text(flags, 'state') ?? process.env.LTZJ_SESSION ?? DEFAULT_SESSION_FILE);
  const session = sessionFile === undefined ? new Session() : Session.load(sessionFile);
  const protocol = new ProtocolClient({
    ns,
    session,
    zone: numberFlag(flags, 'zone'),
    url: text(flags, 'url'),
    os: text(flags, 'os'),
    buildVersion: numberFlag(flags, 'build-version'),
    timeoutMs: numberFlag(flags, 'timeout'),
  });
  const features = new Features({
    protocol,
    ns,
    log,
    heartbeat: false,
    heartbeatOptions: { intervalMs: numberFlag(flags, 'interval') },
  });
  return {
    args,
    flags,
    log,
    ns,
    protocol,
    features,
    session,
    sessionFile,
    deviceIdFile: sessionFile === undefined ? undefined : path.join(path.dirname(sessionFile), DEVICE_ID_FILE),
    note: (message) => {
      if (level !== 'silent') process.stderr.write(`# ${message}\n`);
    },
    mask: (value) => (has(flags, 'no-redact') ? value : mask(value)),
    saveSession: () => {
      if (sessionFile !== undefined) session.save(sessionFile);
    },
  };
}
