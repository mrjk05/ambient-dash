import { describe, expect, it } from 'vitest';
import { feelPhrase } from '../public/js/feel.js';
import { FEEL_RULES } from '../public/js/feel-table.js';

// Calm, medium-dry air unless a test says otherwise.
const f = (o: Partial<{ t: number; a: number; d: number; w: number }>) => feelPhrase({ t: 20, a: 20, d: 12, w: 10, ...o });

describe('feel: by apparent temperature (calm, medium air)', () => {
  const rows: [number, string][] = [
    [4.9, 'It’s super nippy'], [5, 'It’s extra nippy'],
    [10.9, 'It’s extra nippy'], [11, 'It’s a bit nippy'],
    [16.9, 'It’s a bit nippy'], [17, 'Feels mild'],
    [20.9, 'Feels mild'], [21, 'Feels nice'],
    [25.9, 'Feels nice'], [26, 'It’s a bit spicy'],
    [31.9, 'It’s a bit spicy'], [32, 'It’s extra spicy'],
  ];
  for (const [a, text] of rows) it(`A=${a} -> ${text}`, () => expect(f({ t: 20, a, d: 12, w: 5 })).toBe(text));
  it('very cold is super nippy', () => expect(f({ a: -10 })).toBe('It’s super nippy'));
});

describe('feel: really hot', () => {
  it('31 to 34 on the screen is really spicy, 35 and up is hot dog city limits', () => {
    expect(f({ t: 30.4, a: 30 })).toBe('It’s a bit spicy');
    expect(f({ t: 30.5, a: 30 })).toBe('It’s really spicy');
    expect(f({ t: 34.4, a: 36 })).toBe('It’s really spicy');
    expect(f({ t: 34.5, a: 33 })).toBe('It’s hot dog city limits');
    expect(f({ t: 45, a: 47 })).toBe('It’s hot dog city limits');
  });
  it('always wins, even over humid, dry and windy rules', () => {
    for (const o of [{ d: 25, w: 5 }, { d: 5, w: 5 }, { d: 12, w: 50 }, { d: 25, w: 50 }]) {
      expect(f({ t: 31, a: 28, ...o })).toBe('It’s really spicy');
      expect(f({ t: 36, a: 40, ...o })).toBe('It’s hot dog city limits');
    }
  });
});

describe('feel: humid rules', () => {
  it('D>=21 and T>=26: extra sweaty', () => {
    expect(f({ t: 26, d: 21, a: 30 })).toBe('It’s extra sweaty');
    expect(f({ t: 25.9, d: 21, a: 30 })).not.toBe('It’s extra sweaty');
    expect(f({ t: 26, d: 20.9, a: 30 })).not.toBe('It’s extra sweaty');
  });
  it('D>=18 and T>=22: muggy', () => {
    expect(f({ t: 22, d: 18, a: 24 })).toBe('It’s muggy');
    expect(f({ t: 21.9, d: 18, a: 24 })).not.toBe('It’s muggy');
    expect(f({ t: 22, d: 17.9, a: 24 })).not.toBe('It’s muggy');
  });
  it('D>=15 and T>=23: a bit muggy', () => {
    expect(f({ t: 23, d: 15, a: 24 })).toBe('It’s a bit muggy');
    expect(f({ t: 22.9, d: 15, a: 24 })).toBe('Feels nice');
    expect(f({ t: 23, d: 14.9, a: 24 })).toBe('Feels nice');
  });
});

describe('feel: dry rule', () => {
  it('D<10 and T>=29: hot', () => {
    expect(f({ t: 29, d: 9.9, a: 29 })).toBe('It’s super spicy');
    expect(f({ t: 28.9, d: 9.9, a: 28 })).toBe('It’s a bit spicy');
    expect(f({ t: 29, d: 10, a: 29 })).toBe('It’s a bit spicy');
  });
});

describe('feel: windy rules (W>=29)', () => {
  it('limits on A', () => {
    expect(f({ w: 29, a: 9.9 })).toBe('It’s extra nippy in the wind');
    expect(f({ w: 29, a: 10 })).toBe('It’s a bit nippy and windy');
    expect(f({ w: 29, a: 17.9 })).toBe('It’s a bit nippy and windy');
    expect(f({ w: 29, a: 18 })).toBe('Feels fresh and windy');
    expect(f({ w: 29, a: 25.9 })).toBe('Feels fresh and windy');
    expect(f({ w: 29, a: 26 })).toBe('It’s a bit spicy and windy');
    expect(f({ w: 29, a: 33 })).toBe('It’s a bit spicy and windy');
  });
  it('28.9 km/h is not windy', () => {
    expect(f({ w: 28.9, a: 15 })).toBe('It’s a bit nippy');
  });
  it('humid and dry beat windy', () => {
    expect(f({ t: 27, d: 22, a: 31, w: 40 })).toBe('It’s extra sweaty');
    expect(f({ t: 30, d: 5, a: 28, w: 40 })).toBe('It’s super spicy');
  });
});

describe('feel: missing values hide the line', () => {
  it('returns null', () => {
    expect(feelPhrase({ t: 20, a: 20, d: 10, w: undefined as unknown as number })).toBeNull();
    expect(feelPhrase({ t: 20, a: null as unknown as number, d: 10, w: 5 })).toBeNull();
    expect(feelPhrase({ t: NaN, a: 20, d: 10, w: 5 })).toBeNull();
    expect(feelPhrase(null as never)).toBeNull();
    expect(feelPhrase({} as never)).toBeNull();
  });
  it('zero is a real value', () => {
    expect(feelPhrase({ t: 0, a: 0, d: 0, w: 0 })).toBe('It’s super nippy');
  });
});

describe('feel: named cases at 24 degrees', () => {
  it('dew point 10 and calm = nice', () => expect(feelPhrase({ t: 24, a: 24, d: 10, w: 5 })).toBe('Feels nice'));
  it('dew point 16 = a bit muggy', () => expect(feelPhrase({ t: 24, a: 25, d: 16, w: 5 })).toBe('It’s a bit muggy'));
  it('dew point 19 = muggy', () => expect(feelPhrase({ t: 24, a: 26, d: 19, w: 5 })).toBe('It’s muggy'));
  it('strong wind = a windy phrase', () => expect(feelPhrase({ t: 24, a: 22, d: 8, w: 40 })).toMatch(/windy|in the wind/));
});

describe('feel: no gaps', () => {
  it('always returns a phrase over realistic ranges', () => {
    let n = 0;
    for (let t = -10; t <= 48; t += 1) {
      for (let d = -15; d <= 30; d += 1.5) {
        for (let w = 0; w <= 120; w += 5) {
          for (const dA of [-12, -6, -2, 0, 2, 6, 12]) {
            const p = feelPhrase({ t, a: t + dA, d: Math.min(d, t), w });
            expect(typeof p).toBe('string');
            n++;
          }
        }
      }
    }
    expect(n).toBeGreaterThan(10000);
  });
});
