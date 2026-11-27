/**
 * Object storage for card images (S3-compatible). Phase 2 adds uploads; Phase 1 needs
 * only deletion so account deletion removes every image (build prompt §3).
 * All of a user's objects live under `users/<userId>/`.
 */
export interface ObjectStorage {
  deletePrefix(prefix: string): Promise<number>;
}

export const userPrefix = (userId: string) => `users/${userId}/`;

/** Dev/test implementation. The S3 implementation lands with uploads in Phase 2. */
export class MemoryObjectStorage implements ObjectStorage {
  objects = new Map<string, Buffer>();
  async deletePrefix(prefix: string): Promise<number> {
    let n = 0;
    for (const k of [...this.objects.keys()]) if (k.startsWith(prefix)) n += Number(this.objects.delete(k));
    return n;
  }
}
