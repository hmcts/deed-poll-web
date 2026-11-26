import type { SessionData } from "express-session";
import { Store } from "express-session";
import type { Pool, PoolClient } from "pg";
import format from "pg-format";

export class PostgresStore extends Store {
  private readonly pool: Pool;
  private readonly tableName: string;
  private readonly schemaName: string;
  private readonly ttl: number;
  private readonly disableTouch: boolean;
  private readonly cleanupInterval: number;
  private cleanupTimer?: NodeJS.Timeout;
  private tableInitialized = false;

  constructor(options: PostgresStoreOptions) {
    super();

    if (!options.pool) {
      throw new Error("PostgreSQL connection pool is required");
    }

    this.pool = options.pool;
    this.tableName = options.tableName || "session";
    this.schemaName = options.schemaName || "public";
    this.ttl = options.ttl || 86400;
    this.disableTouch = options.disableTouch || false;
    this.cleanupInterval = options.cleanupInterval || 900000; // 15 minutes default

    this.initTable()
      .then(() => {
        if (this.cleanupInterval > 0) {
          this.startCleanup();
        }
      })
      .catch((err) => {
        console.error("Failed to initialize session table:", err);
      });
  }

  private async initTable(): Promise<void> {
    const client = await this.pool.connect();
    try {
      const createTableQuery = format(
        "CREATE TABLE IF NOT EXISTS %I.%I (sid VARCHAR(255) PRIMARY KEY, sess JSONB NOT NULL, expire TIMESTAMPTZ NOT NULL)",
        this.schemaName,
        this.tableName
      );
      await client.query(createTableQuery);

      const createIndexQuery = format("CREATE INDEX IF NOT EXISTS %I ON %I.%I (expire)", `idx_${this.tableName}_expire`, this.schemaName, this.tableName);
      await client.query(createIndexQuery);

      this.tableInitialized = true;
    } finally {
      client.release();
    }
  }

  private startCleanup(): void {
    this.cleanupTimer = setInterval(() => {
      this.clearExpiredSessions().catch((err) => {
        console.error("Failed to clear expired sessions:", err);
      });
    }, this.cleanupInterval);

    if (this.cleanupTimer.unref) {
      this.cleanupTimer.unref();
    }
  }

  private async clearExpiredSessions(): Promise<void> {
    if (!this.tableInitialized) return;

    const client = await this.pool.connect();
    try {
      const query = format("DELETE FROM %I.%I WHERE expire < NOW()", this.schemaName, this.tableName);
      await client.query(query);
    } finally {
      client.release();
    }
  }

  private getExpireDate(session: SessionData): Date {
    let ttl = this.ttl;
    if (session.cookie?.maxAge) {
      ttl = Math.floor(session.cookie.maxAge / 1000);
    }
    return new Date(Date.now() + ttl * 1000);
  }

  get(sid: string, callback: (err: unknown, session?: SessionData | null) => void): void {
    if (!this.tableInitialized) {
      callback(null, null);
      return;
    }
    this.complete(
      this.withClient(async (client) => {
        const query = format("SELECT sess FROM %I.%I WHERE sid = $1 AND expire > NOW()", this.schemaName, this.tableName);
        const result = await client.query<{ sess: SessionData }>(query, [sid]);
        return result.rows[0]?.sess ?? null;
      }),
      callback
    );
  }

  set(sid: string, session: SessionData, callback?: (err?: unknown) => void): void {
    this.complete(this.setSession(sid, session), callback);
  }

  private async setSession(sid: string, session: SessionData): Promise<void> {
    if (!this.tableInitialized) await this.initTable();
    await this.withClient(async (client) => {
      const query = format(
        "INSERT INTO %I.%I (sid, sess, expire) VALUES ($1, $2, $3) ON CONFLICT (sid) DO UPDATE SET sess = $2, expire = $3",
        this.schemaName,
        this.tableName
      );
      await client.query(query, [sid, JSON.stringify(session), this.getExpireDate(session)]);
    });
  }

  destroy(sid: string, callback?: (err?: unknown) => void): void {
    if (!this.tableInitialized) {
      callback?.(null);
      return;
    }
    this.complete(
      this.withClient(async (client) => {
        const query = format("DELETE FROM %I.%I WHERE sid = $1", this.schemaName, this.tableName);
        await client.query(query, [sid]);
      }),
      callback
    );
  }

  touch(sid: string, session: SessionData, callback?: (err?: unknown) => void): void {
    if (this.disableTouch || !this.tableInitialized) {
      callback?.(null);
      return;
    }
    this.complete(
      this.withClient(async (client) => {
        const query = format("UPDATE %I.%I SET expire = $2 WHERE sid = $1", this.schemaName, this.tableName);
        await client.query(query, [sid, this.getExpireDate(session)]);
      }),
      callback
    );
  }

  clear(callback?: (err?: unknown) => void): void {
    if (!this.tableInitialized) {
      callback?.(null);
      return;
    }
    this.complete(
      this.withClient(async (client) => {
        const query = format("DELETE FROM %I.%I", this.schemaName, this.tableName);
        await client.query(query);
      }),
      callback
    );
  }

  length(callback: (err: unknown, length?: number) => void): void {
    if (!this.tableInitialized) {
      callback(null, 0);
      return;
    }
    this.complete(
      this.withClient(async (client) => {
        const query = format("SELECT COUNT(*) FROM %I.%I", this.schemaName, this.tableName);
        const result = await client.query<{ count: string }>(query);
        return Number.parseInt(result.rows[0].count, 10);
      }),
      callback
    );
  }

  all(callback: (err: unknown, sessions?: SessionData[] | { [sid: string]: SessionData } | null) => void): void {
    if (!this.tableInitialized) {
      callback(null, {});
      return;
    }
    this.complete(
      this.withClient(async (client) => {
        const query = format("SELECT sid, sess FROM %I.%I WHERE expire > NOW()", this.schemaName, this.tableName);
        const result = await client.query<{ sid: string; sess: SessionData }>(query);
        const sessions: { [sid: string]: SessionData } = {};
        for (const row of result.rows) sessions[row.sid] = row.sess;
        return sessions;
      }),
      callback
    );
  }

  private async withClient<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      return await operation(client);
    } finally {
      client.release();
    }
  }

  private complete<T>(operation: Promise<T>, callback?: (err: unknown, result?: T) => void): void {
    void operation.then(
      (result) => callback?.(null, result),
      (error: unknown) => callback?.(error)
    );
  }

  stopCleanup(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
  }
}

interface PostgresStoreOptions {
  pool?: Pool;
  tableName?: string;
  schemaName?: string;
  cleanupInterval?: number;
  ttl?: number;
  disableTouch?: boolean;
}
