import { describe, expect, it } from 'vitest';
import { feelPhrase } from '../public/js/feel.js';
import { FEEL_RULES } from '../public/js/feel-table.js';

// Calm, medium-dry air unless a test says otherwise.
const f = (o: Partial<{ t: number; a: number; d: number; w: number }>) => feelPhrase({ t: 20, a: 20, d: 12, w: 10, ...o });

describe('feel: by apparent temperature (calm, medium air)', () => {
  const rows: [number, string][] = [
    [4.9, 'Feels freezing'], [5, 'Feels cold'],
    [10.9, 'Feels cold'], [11, 'Feels cool'],
    [16.9, 'Feels cool'], [17, 'Feels mild'],
    [20.9, 'Feels mild'], [21, 'Feels nice'],
    [25.9, 'Feels nice'], [26, 'Feels warm'],
    [31.9, 'Feels warm'], [32, 'Feels hot'],
    [37.9, 'Feels hot'], [38, 'Feels dangerously hot'],
  ];
  for (const [a, text] of rows) it(`A=${a} -> ${text}`, () => expect(f({ t: 20, a, d: 12, w: 5 })).toBe(text));
  it('very cold is freezing', () => expect(f({ a: -10 })).toBe('Feels freezing'));
});

describe('feel: humid rules', () => {
  it('D>=21 and T>=26: oppressive', () => {
    expect(f({ t: 26, d: 21, a: 30 })).toBe('Feels oppressive and sticky');
    expect(f({ t: 25.9, d: 21, a: 30 })).not.toBe('Feels oppressive and sticky');
    expect(f({ t: 26, d: 20.9, a: 30 })).not.toBe('Feels oppressive and sticky');
  });
  it('D>=18 and T>=22: muggy', () => {
    expect(f({ t: 22, d: 18, a: 24 })).toBe('Feels muggy and sticky');
    expect(f({ t: 21.9, d: 18, a: 24 })).not.toBe('Feels muggy and sticky');
    expect(f({ t: 22, d: 17.9, a: 24 })).not.toBe('Feels muggy and sticky');
  });
  it('D>=15 and T>=23: a bit humid', () => {
    expect(f({ t: 23, d: 15, a: 24 })).toBe('Feels a bit humid');
    expect(f({ t: 22.9, d: 15, a: 24 })).toBe('Feels nice');
    expect(f({ t: 23, d: 14.9, a: 24 })).toBe('Feels nice');
  });
});

describe('feel: dry rules', () => {
  it('D<10 and T>=35: very hot and dry', () => {
    expect(f({ t: 35, d: 9.9, a: 35 })).toBe('Feels very hot and dry');
    expect(f({ t: 34.9, d: 9.9, a: 35 })).toBe('Feels dry and hot');
    expect(f({ t: 35, d: 10, a: 35 })).toBe('Feels hot');
  });
  it('D<10 and T>=29: dry and hot', () => {
    expect(f({ t: 29, d: 9.9, a: 29 })).toBe('Feels dry and hot');
    expect(f({ t: 28.9, d: 9.9, a: 28 })).toBe('Feels warm');
    expect(f({ t: 29, d: 10, a: 29 })).toBe('Feels warm');
  });
});

describe('feel: windy rules (W>=29)', () => {
  it('limits on A', () => {
    expect(f({ w: 29, a: 9.9 })).toBe('Feels freezing in the wind');
    expect(f({ w: 29, a: 10 })).toBe('Feels cold and windy');
    expect(f({ w: 29, a: 17.9 })).toBe('Feels cold and windy');
    expect(f({ w: 29, a: 18 })).toBe('Feels fresh and windy');
    expect(f({ w: 29, a: 25.9 })).toBe('Feels fresh and windy');
    expect(f({ w: 29, a: 26 })).toBe('Feels warm and windy');
    expect(f({ w: 29, a: 33 })).toBe('Feels warm and windy');
  });
  it('28.9 km/h is not windy', () => {
    expect(f({ w: 28.9, a: 15 })).toBe('Feels cool');
  });
});

describe('feel: order and danger', () => {
  it('A>=38 always wins, even over humid, dry and windy rules', () => {
    expect(f({ a: 38, t: 38, d: 25, w: 50 })).toBe('Feels dangerously hot');
    expect(f({ a: 38, t: 38, d: 5, w: 50 })).toBe('Feels dangerously hot');
    expect(f({ a: 37.9, t: 38, d: 5, w: 5 })).toBe('Feels very hot and dry');
    expect(f({ a: 37.9, t: 38, d: 25, w: 5 })).toBe('Feels oppressive and sticky');
    expect(FEEL_RULES[0]).toMatchObject({ aMin: 38 });
  });
  it('humid beats dry and windy; dry beats windy', () => {
    expect(f({ t: 27, d: 22, a: 31, w: 40 })).toBe('Feels oppressive and sticky');
    expect(f({ t: 36, d: 5, a: 34, w: 40 })).toBe('Feels very hot and dry');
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
    expect(feelPhrase({ t: 0, a: 0, d: 0, w: 0 })).toBe('Feels freezing');
  });
});

describe('feel: named cases at 24 degrees', () => {
  it('dew point 10 and calm = nice', () => expect(feelPhrase({ t: 24, a: 24, d: 10, w: 5 })).toBe('Feels nice'));
  it('dew point 16 = a bit humid', () => expect(feelPhrase({ t: 24, a: 25, d: 16, w: 5 })).toBe('Feels a bit humid'));
  it('dew point 19 = muggy and sticky', () => expect(feelPhrase({ t: 24, a: 26, d: 19, w: 5 })).toBe('Feels muggy and sticky'));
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
