// Small pieces @ltzj/cdkey's client relies on that older mobile WebViews do not have:
// AbortSignal.any (Chrome 116+ / Safari 17.4+) and AbortSignal.timeout (Chrome 103+ /
// Safari 16.4+). Players often open this page in WeChat or an older phone browser, so fill them
// in before the first fetch. Only what the client uses is polyfilled.

const AbortSignalCtor = AbortSignal as typeof AbortSignal & {
  any?: (signals: Iterable<AbortSignal>) => AbortSignal;
  timeout?: (ms: number) => AbortSignal;
};

if (typeof AbortSignalCtor.any !== 'function') {
  AbortSignalCtor.any = (signals) => {
    const controller = new AbortController();
    for (const signal of signals) {
      if (signal.aborted) {
        controller.abort(signal.reason);
        break;
      }
      signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
    }
    return controller.signal;
  };
}

if (typeof AbortSignalCtor.timeout !== 'function') {
  AbortSignalCtor.timeout = (ms) => {
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    }, ms);
    return controller.signal;
  };
}

export {};
