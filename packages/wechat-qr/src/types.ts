// 与 `@ltzj/protocol` 相同的 `Fetch` 形状，以便共享同一个 `fetch` 选项。

export type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>;
