import postgres from 'postgres';

const g = globalThis as unknown as { __sql?: postgres.Sql };

/** One pool per process. The dev server reloads modules, so it is kept on globalThis. */
export const sql: postgres.Sql =
  g.__sql ?? (g.__sql = postgres(process.env.DATABASE_URL ?? 'postgres://localhost:5433/tarnfield', { max: 5, prepare: false, onnotice: () => {} }));

export type Tx = postgres.TransactionSql;
