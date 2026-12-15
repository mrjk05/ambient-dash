// Stand-ins for Durable Object storage and the namespace, so tests run in plain Node.
import { CalendarCore, type Storage } from '../../src/calendar/store.js';

export class FakeStorage implements Storage {
  data = new Map<string, unknown>();
  alarm: number | null = null;
  puts = 0;
  async get<T>(key: string): Promise<T | undefined> {
    return this.data.get(key) as T | undefined;
  }
  async put(key: string, value: unknown): Promise<void> {
    this.puts++;
    this.data.set(key, JSON.parse(JSON.stringify(value)));
  }
  async delete(keys: string[]): Promise<number> {
    let n = 0;
    for (const k of keys) if (this.data.delete(k)) n++;
    return n;
  }
  async list<T>(o: { prefix: string }): Promise<Map<string, T>> {
    const m = new Map<string, T>();
    for (const [k, v] of this.data) if (k.startsWith(o.prefix)) m.set(k, v as T);
    return m;
  }
  async getAlarm(): Promise<number | null> {
    return this.alarm;
  }
  async setAlarm(t: number): Promise<void> {
    this.alarm = t;
  }
  /** What the platform does: the alarm fires, then it is cleared. */
  fireAlarm(core: CalendarCore, now: number): Promise<void> {
    this.alarm = null;
    return core.refresh(now);
  }
}

/** A fake namespace that answers /read from a core and counts the calls. */
export function fakeCal(core: CalendarCore, clock: () => number = () => Date.now()) {
  const calls: boolean[] = [];
  const ns = {
    idFromName: (n: string) => n,
    get: () => ({
      fetch: async (_u: string, init: { body: string }) => {
        const dev = (JSON.parse(init.body) as { dev: boolean }).dev;
        calls.push(dev);
        return Response.json(await core.read(clock(), dev));
      },
    }),
  };
  return { ns: ns as unknown as DurableObjectNamespace, calls };
}
