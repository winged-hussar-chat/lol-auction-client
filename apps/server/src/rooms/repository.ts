import type { StoredRoom } from "./types.js";

export interface RoomRepository {
  loadByCode(code: string): Promise<StoredRoom | undefined>;
  save(room: StoredRoom): Promise<void>;
}

export class InMemoryRoomRepository implements RoomRepository {
  private readonly rooms = new Map<string, StoredRoom>();

  async loadByCode(code: string): Promise<StoredRoom | undefined> {
    const room = this.rooms.get(code);
    return room ? structuredClone(room) : undefined;
  }

  async save(room: StoredRoom): Promise<void> {
    this.rooms.set(room.code, structuredClone(room));
  }
}
