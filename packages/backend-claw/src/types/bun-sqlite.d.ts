/**
 * Minimal type declarations for bun:sqlite (Bun built-in module).
 * These declarations are used only for DTS generation (tsup);
 * at runtime the module is provided by Bun.
 */
declare module 'bun:sqlite' {
  class Statement<Params = unknown[], Result = unknown> {
    all(...params: Params): Result[]
    get(...params: Params): Result | undefined
    run(...params: Params): { changes: number; lastInsertRowid: number }
  }

  class Database {
    constructor(
      path: string,
      options?: { readonly?: boolean; create?: boolean }
    )
    prepare<Params = unknown[], Result = unknown>(
      sql: string
    ): Statement<Params, Result>
    run<Params = unknown[]>(
      sql: string,
      ...params: Params
    ): { changes: number; lastInsertRowid: number }
    query<Params = unknown[], Result = unknown>(
      sql: string
    ): Statement<Params, Result>
    exec(sql: string): void
    close(): void
    readonly memory: boolean
    readonly readonly: boolean
  }

  export type { Database, Statement }
}
