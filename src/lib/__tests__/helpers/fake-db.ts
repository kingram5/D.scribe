/**
 * Minimal stand-in for the Supabase query builder, for route and pipeline
 * tests. Every chain resolves through one handler per table, which sees the
 * operation, the selected columns and the filters, and returns the rows.
 * Writes are recorded so a test can assert what would have been saved.
 */

export interface FakeQuery {
  table: string;
  op: "select" | "insert" | "update" | "upsert" | "delete";
  cols: string;
  filters: [string, string, unknown][];
  payload?: unknown;
  single: boolean;
}

export type TableHandler = (q: FakeQuery) => unknown;

export interface FakeDb {
  db: { from: (table: string) => unknown; rpc: (...args: unknown[]) => Promise<{ data: unknown; error: null }> };
  writes: FakeQuery[];
}

export function filterValue(q: FakeQuery, key: string, kind = "eq"): unknown {
  return q.filters.find(([k, f]) => k === kind && f === key)?.[2];
}

export function fakeDb(handlers: Record<string, TableHandler>): FakeDb {
  const writes: FakeQuery[] = [];
  const from = (table: string) => {
    const q: FakeQuery = { table, op: "select", cols: "*", filters: [], single: false };
    const resolve = () => {
      const handler = handlers[table];
      const data = handler ? handler(q) : q.op === "select" ? (q.single ? null : []) : null;
      return { data: data === undefined ? null : data, error: null };
    };
    const filter = (kind: string) => (key: string, value?: unknown) => { q.filters.push([kind, key, value]); return b; };
    const write = (op: FakeQuery["op"]) => (payload?: unknown) => {
      q.op = op;
      q.payload = payload;
      writes.push(q);
      return b;
    };
    const b: Record<string, unknown> = {
      select: (cols?: string) => { if (q.op === "select") q.cols = cols ?? "*"; return b; },
      not: filter("not"), eq: filter("eq"), neq: filter("neq"), in: filter("in"), lt: filter("lt"), gt: filter("gt"),
      order: filter("order"), limit: filter("limit"),
      insert: write("insert"), update: write("update"), upsert: write("upsert"), delete: write("delete"),
      single: () => { q.single = true; return Promise.resolve(resolve()); },
      maybeSingle: () => { q.single = true; return Promise.resolve(resolve()); },
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(resolve()).then(ok, bad),
    };
    return b;
  };
  return { db: { from, rpc: async () => ({ data: 0, error: null }) }, writes };
}
