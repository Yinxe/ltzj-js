// The same `Fetch` shape as `@ltzj/protocol`, so that one `fetch` option can be shared.

export type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>;
