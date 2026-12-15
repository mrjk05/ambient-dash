import { describe, expect, it } from 'vitest';
import { cleanTitle, isBirthday, isRealLocation } from '../src/calendar/clean.js';

describe('cleanTitle', () => {
  it('strips repeated prefixes', () => {
    expect(cleanTitle('RE: RE: FW: Fwd: Budget review').title).toBe('Budget review');
    expect(cleanTitle('Invitation: Team lunch').title).toBe('Team lunch');
    expect(cleanTitle('Updated invitation: Team lunch').title).toBe('Team lunch');
    expect(cleanTitle('Confirmed | Site visit').title).toBe('Site visit');
    expect(cleanTitle('re:Fw: Updated invitation: Quarterly plan').title).toBe('Quarterly plan');
  });
  it('removes the Google invitation date tail', () => {
    expect(cleanTitle('Invitation: Team lunch @ Wed Dec 16, 2026 12pm - 1pm (AEDT) (me@example.com)').title).toBe('Team lunch');
  });
  it('splits "Meeting with X to discuss Y"', () => {
    expect(cleanTitle('Meeting with Pat Example to discuss the roadmap')).toEqual({ title: 'Pat Example', detail: 'the roadmap' });
    expect(cleanTitle('RE: Meeting with Pat to discuss pricing')).toEqual({ title: 'Pat', detail: 'pricing' });
  });
  it('never returns an empty title', () => {
    expect(cleanTitle('').title).toBe('Busy');
    expect(cleanTitle(null).title).toBe('Busy');
    expect(cleanTitle('   ').title).toBe('Busy');
    expect(cleanTitle('RE:').title.length).toBeGreaterThan(0);
    expect(cleanTitle('Invitation:  ').title.length).toBeGreaterThan(0);
    expect(cleanTitle('Meeting with  to discuss ').title.length).toBeGreaterThan(0);
  });
  it('keeps ordinary titles alone', () => {
    expect(cleanTitle('Alice <> Bob').title).toBe('Alice <> Bob');
    expect(cleanTitle('Research: new ideas').title).toBe('Research: new ideas');
  });
});

describe('places and birthdays', () => {
  it('knows a video link from a place', () => {
    expect(isRealLocation('')).toBe(false);
    expect(isRealLocation('https://teams.microsoft.com/l/meetup-join/abc')).toBe(false);
    expect(isRealLocation('Zoom Meeting')).toBe(false);
    expect(isRealLocation('Level 2, 33 Example St')).toBe(true);
  });
  it('finds birthdays', () => {
    expect(isBirthday("Sam's Birthday")).toBe(true);
    expect(isBirthday('Birthdays')).toBe(false);
    expect(isBirthday('Budget')).toBe(false);
  });
});
