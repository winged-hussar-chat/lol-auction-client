export class RoomCommandQueue {
  private readonly tails = new Map<string, Promise<void>>();

  async run<T>(roomCode: string, command: () => Promise<T>): Promise<T> {
    const key = roomCode.trim().toUpperCase();
    const previous = this.tails.get(key) ?? Promise.resolve();
    const result = previous.catch(() => undefined).then(command);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(key, tail);
    try {
      return await result;
    } finally {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}
