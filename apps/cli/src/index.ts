#!/usr/bin/env node
// Command line for the 雷霆战机：集结 protocol toolkit, on @ltzj/features, @ltzj/protocol and @ltzj/ns.
//
//   ltzj zones                                           the zone table (cfg_zone_data)
//   ltzj cmds [keyword]                                  commands whose name or class contains keyword
//   ltzj show <UpCmdName|cmdId>                          class, fields and defaults of one command
//   ltzj send <UpCmdName|cmdId> [key=value …] [--json '{"k":v}']
//                                                        encrypt with ns, POST, decrypt, print the response
//   ltzj app-login --result '{"uid":…,"token":…}'        UpCmdAppLogin: SDK loginResult → openId (saved)
//   ltzj login [--open-id ID] [--flow-type N]            UpCmdLogin: openId → uid/sid (saved)
//   ltzj qr-login [--wait S] [--qr-out FILE] [--no-qr]   WeChat QR code in the terminal → scan → SDK login →
//                                                        UpCmdAppLogin → UpCmdLogin → … (saved)
//   ltzj logout                                           stop the heartbeat, forget the session
//   ltzj heartbeat [--seconds N] [--interval MS]         UpCmdHeartbeat every 10 s until Ctrl-C or N seconds
//   ltzj notices [--channel N] [--all] [--text]          the announcements from the CDN (no login needed)
//   ltzj cdkey [--all] [--new] [--code CODE] [--text]    the latest 兑换码 from the list on RunJS (no login needed)
//   ltzj decrypt FILE                                     decrypt a saved response body
//   ltzj fingerprint [--device NAME] [--user-agent UA]   what every request puts on the wire
//   ltzj selftest                                         offline: ns self-check, request layout, encryption
//
// Request: JSON of the request data (`head`, then the class fields) → ns.e / ns.ge → POST octet-stream.
// Response: ns.d → JSON `{ head: { cmdId, success, state, msg, … }, …body }`.
//
// Options: --zone N | --url URL        --state FILE | --no-state        --sid S --uid U (adopt a session)
//          --seq N (manual cmdSequence) --os OS   --build-version N     --dry-run   --save-raw FILE
//          --timeout MS   --wasm PATH   --channel login|front           --quiet
//          --log-level trace|debug|info|warn|error|silent (stderr)      --verbose (= --log-level debug)
//          --log FILE (JSON lines, debug level)                         --no-redact
//          --no-qr (qr-login: do not draw the code)   --qr-out FILE (save its image)   --wait S (give up after)
//          --pipeline (login, qr-login: the client's post-login request sequence)
//          --jitter MIN,MAX (ms before each pipeline request)
//          --no-fingerprint (use the platform fetch instead of the Android headers + TLS)
//          --device NAME (which phone to look like)   --user-agent UA   --no-keep-alive
//
// stdout carries the result (JSON unless stated); status lines and logs go to stderr.
// Exit code: 0 ok, 2 the server reports a failure, 1 anything else.
// Without --state, uid/sid/openId are kept in ./.ltzj-session.json (mode 0600; do not commit it).

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { has, parseArgs } from './args.ts';
import * as commands from './commands.ts';
import { buildContext } from './context.ts';

const USAGE = `ltzj <command> [arguments]

  zones                                      the zone table (cfg_zone_data)
  cmds [keyword]                             commands whose name or class contains keyword
  show <UpCmdName|cmdId>                     class, fields and defaults of one command
  send <UpCmdName|cmdId> [key=value …]        encrypt with ns, POST, decrypt, print the response
        [--json '{"k":v}'] [--dry-run] [--save-raw FILE] [--channel login|front] [--seq N]
  app-login --result '{"uid":…,"token":…}'    UpCmdAppLogin: SDK loginResult → openId, saved for login
  login [--open-id ID] [--flow-type N]       UpCmdLogin: openId → uid/sid
  qr-login [--wait S] [--qr-out FILE] [--no-qr]  WeChat QR code to scan, then the whole login
        [--seconds N] (keep the heartbeat going) [--wx-app-id ID] [--device-id ID] [--pipeline]
  logout                                     stop the heartbeat, forget the session
  heartbeat [--seconds N] [--interval MS]    UpCmdHeartbeat every 10 s until Ctrl-C or N seconds
  notices [--channel N] [--all] [--text]     the announcements from the CDN (no login needed)
  cdkey [--all] [--new] [--code CODE]        the latest 兑换码 from the list on RunJS, those that can
        [--text]                             still be used; --all with the expired, --new the new ones
  decrypt FILE                               decrypt a saved response body
  fingerprint [--device NAME]                the headers and TLS settings every request sends
  selftest                                   offline: ns self-check, request layout, encryption

  --zone N | --url URL        --state FILE | --no-state     --sid S --uid U   --os OS
  --build-version N           --timeout MS                  --wasm PATH       --quiet
  --log-level trace…silent    --verbose (= debug)           --log FILE        --no-redact
  --pipeline (login, qr-login: the client's post-login request sequence, --jitter MIN,MAX ms)
  --device NAME (the phone to look like)   --user-agent UA   --no-keep-alive
  --no-fingerprint (send with the platform fetch instead of the Android headers + TLS)

stdout carries the result (JSON unless stated); status lines and logs go to stderr.
Exit code: 0 ok, 2 the server reports a failure, 1 anything else.`;

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  const [action, ...rest] = args._;
  if (!action || has(args.flags, 'help')) {
    process.stdout.write(`${USAGE}\n`);
    return action === undefined && !has(args.flags, 'help') ? 1 : 0;
  }
  const ctx = await buildContext(args);
  switch (action) {
    case 'zones': return commands.zones(ctx);
    case 'cmds': return commands.cmds(ctx, rest);
    case 'show': return commands.show(ctx, rest);
    case 'send': return commands.send(ctx, rest);
    case 'app-login': return commands.appLogin(ctx);
    case 'login': return commands.login(ctx);
    case 'qr-login': return commands.qrLogin(ctx);
    case 'logout': return commands.logout(ctx);
    case 'heartbeat': return commands.heartbeat(ctx);
    case 'notices': return commands.notices(ctx);
    case 'cdkey': return commands.cdkey(ctx);
    case 'decrypt': return commands.decrypt(ctx, rest);
    case 'fingerprint': return commands.fingerprint(ctx);
    case 'selftest': return commands.selftest(ctx);
    default:
      throw new Error(`unknown command "${action}"; run "ltzj --help"`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  // `ltzj zones | head`: the reader is done, not an error worth a stack trace
  process.stdout.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EPIPE') process.exit(0);
    throw err;
  });
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    },
  );
}
