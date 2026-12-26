// Command line arguments: `--flag`, `--flag=value`, `--flag value`, and positionals.

export type FlagValue = string | true;
export interface Args {
  /** Positional arguments, the command first. */
  _: string[];
  flags: Record<string, FlagValue>;
}

export const BOOLEAN_FLAGS: ReadonlySet<string> = new Set([
  'dry-run', 'no-state', 'quiet', 'help', 'verbose', 'no-redact', 'all', 'text', 'no-qr', 'new',
  'fingerprint', 'no-fingerprint', 'pipeline', 'no-keep-alive',
]);

export function parseArgs(argv: string[]): Args {
  const args: Args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const eq = key.indexOf('=');
      if (eq >= 0) args.flags[key.slice(0, eq)] = key.slice(eq + 1);
      else if (BOOLEAN_FLAGS.has(key)) args.flags[key] = true;
      else if (i + 1 < argv.length) args.flags[key] = argv[++i]!;
      else args.flags[key] = true;
    } else {
      args._.push(arg);
    }
  }
  return args;
}

export function has(flags: Args['flags'], name: string): boolean {
  return flags[name] === true;
}

/** A flag given as `--name value` or `--name=value`; undefined for a bare boolean or nothing. */
export function text(flags: Args['flags'], name: string): string | undefined {
  const value = flags[name];
  return typeof value === 'string' ? value : undefined;
}

/** A JSON value when it parses, the text itself otherwise: `3` → 3, `x=y` → "x=y". */
export function parseValue(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

/** `key=value` pairs; values parsed as JSON when they parse. */
export function parsePairs(pairs: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    if (eq < 0) throw new Error(`expected key=value, got "${pair}"`);
    out[pair.slice(0, eq)] = parseValue(pair.slice(eq + 1));
  }
  return out;
}

export function numberFlag(flags: Args['flags'], name: string): number | undefined {
  const value = text(flags, name);
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`--${name} needs a number, got "${value}"`);
  return number;
}
