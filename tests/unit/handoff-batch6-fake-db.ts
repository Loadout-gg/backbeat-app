import { vi } from "vitest"

// Minimal in-memory PostgREST stand-in for the batch-6 action tests: one row per table,
// filters (eq/neq/is/lte) are evaluated against it, so a conditional write really matches or not.
type Row = Record<string, unknown>
type Filter = (row: Row) => boolean

export function fakeDb(rows: Record<string, Row[]>) {
  const writes: { table: string; patch: Row }[] = []
  function from(table: string) {
    const filters: Filter[] = []
    let patch: Row | null = null
    let inserted: Row | null = null
    const run = () => {
      if (inserted) {
        const row = { id: `${table}-${(rows[table] ?? []).length + 1}`, ...inserted }
        rows[table] = [...(rows[table] ?? []), row]
        writes.push({ table, patch: inserted })
        return { data: { ...row }, error: null }
      }
      const matched = (rows[table] ?? []).filter((row) => filters.every((filter) => filter(row)))
      if (patch) {
        for (const row of matched) Object.assign(row, patch)
        writes.push({ table, patch })
      }
      return { data: matched[0] ? { ...matched[0] } : null, error: null }
    }
    const chain: Record<string, unknown> = {
      select: () => chain,
      update: (value: Row) => { patch = value; return chain },
      insert: (value: Row) => { inserted = value; return chain },
      eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return chain },
      neq: (column: string, value: unknown) => { filters.push((row) => row[column] !== value); return chain },
      is: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return chain },
      lte: (column: string, value: string) => { filters.push((row) => String(row[column]) <= value); return chain },
      maybeSingle: vi.fn(async () => run()),
      single: vi.fn(async () => run()),
    }
    return chain
  }
  return { client: { from: vi.fn(from), auth: { getUser: vi.fn(async () => ({ data: { user: { id: "user-a" } }, error: null })) } }, writes }
}
