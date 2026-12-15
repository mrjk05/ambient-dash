// A tiny in-memory stand-in for a KV namespace.
export class FakeKV {
  store = new Map<string, string>();
  puts = 0;
  async get(key: string, type?: string): Promise<unknown> {
    const v = this.store.get(key);
    if (v === undefined) return null;
    return type === 'json' ? JSON.parse(v) : v;
  }
  async put(key: string, value: string): Promise<void> {
    this.puts++;
    this.store.set(key, value);
  }
}

export const kv = (): FakeKV => new FakeKV();
