// @ltzj/cdkey 客户端依赖、但较旧的移动端 WebView 不具备的小型补丁：
// AbortSignal.any（Chrome 116+ / Safari 17.4+）和 AbortSignal.timeout（Chrome 103+ /
// Safari 16.4+）。玩家常在微信或较旧的手机浏览器中打开此页面，因此要在
// 首次请求前补齐它们。只 polyfill 客户端用到的部分。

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
