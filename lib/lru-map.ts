export interface LruMapOptions<V> {
  cap: number;
  onEvict?: (value: V) => void;
}

export class LruMap<K, V> {
  private readonly entries = new Map<K, V>();
  private readonly cap: number;
  private readonly onEvict?: (value: V) => void;

  constructor(options: LruMapOptions<V>) {
    this.cap = Math.max(1, Math.floor(options.cap));
    this.onEvict = options.onEvict;
  }

  get size(): number {
    return this.entries.size;
  }

  get(key: K): V | undefined {
    const value = this.entries.get(key);
    if (value === undefined) return undefined;
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  set(key: K, value: V): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    this.evictOverflow();
  }

  delete(key: K): boolean {
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  private evictOverflow(): void {
    while (this.entries.size > this.cap) {
      const oldest = this.entries.entries().next();
      if (oldest.done) return;
      const [key, value] = oldest.value;
      this.entries.delete(key);
      this.onEvict?.(value);
    }
  }
}