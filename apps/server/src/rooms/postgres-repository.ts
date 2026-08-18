import { Pool } from "pg";
import type { RoomRepository } from "./repository.js";
import type { StoredRoom } from "./types.js";

export class PostgresRoomRepository implements RoomRepository {
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  async initialize(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS game_rooms (
        code TEXT PRIMARY KEY,
        room_id UUID NOT NULL UNIQUE,
        payload JSONB NOT NULL,
        state_version BIGINT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      )
    `);
  }

  async loadByCode(code: string): Promise<StoredRoom | undefined> {
    const result = await this.pool.query<{ payload: StoredRoom }>(
      "SELECT payload FROM game_rooms WHERE code = $1",
      [code],
    );
    return result.rows[0]?.payload;
  }

  async save(room: StoredRoom): Promise<void> {
    await this.pool.query(
      `INSERT INTO game_rooms
        (code, room_id, payload, state_version, created_at, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6)
       ON CONFLICT (code) DO UPDATE SET
         payload = EXCLUDED.payload,
         state_version = EXCLUDED.state_version,
         updated_at = EXCLUDED.updated_at`,
      [
        room.code,
        room.id,
        JSON.stringify(room),
        room.state.version,
        room.createdAt,
        room.updatedAt,
      ],
    );
  }

  async healthCheck(): Promise<void> {
    await this.pool.query("SELECT 1");
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
