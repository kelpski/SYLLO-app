export interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

/** Routes requests to handlers by "METHOD url-prefix". Unmatched requests fail the test. */
export function mockFetch(routes: Array<[string, (req: Recorded) => { status?: number; json?: unknown; text?: string }]>) {
  const calls: Recorded[] = [];
  const fn = async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = Object.fromEntries(Object.entries((init?.headers as Record<string, string>) ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    const req: Recorded = { url, method, headers, body: typeof init?.body === "string" ? init.body : null };
    calls.push(req);
    const route = routes.find(([key]) => {
      const [m, prefix] = key.split(" ", 2) as [string, string];
      return m === method && url.startsWith(prefix);
    });
    if (!route) throw new Error(`Unexpected request ${method} ${url}`);
    const res = route[1](req);
    const body = res.text ?? (res.json === undefined ? "" : JSON.stringify(res.json));
    return new Response(body || null, { status: res.status ?? 200, headers: { "content-type": "application/json" } });
  };
  return { fetch: fn, calls };
}
