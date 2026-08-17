export class SessionConnectionTracker {
  private readonly connections = new Map<string, Set<string>>();

  bind(sessionKey: string, connectionId: string): number {
    const ids = this.connections.get(sessionKey) ?? new Set<string>();
    ids.add(connectionId);
    this.connections.set(sessionKey, ids);
    return ids.size;
  }

  release(sessionKey: string, connectionId: string): number {
    const ids = this.connections.get(sessionKey);
    if (!ids) return 0;
    ids.delete(connectionId);
    if (ids.size === 0) this.connections.delete(sessionKey);
    return ids.size;
  }
}
