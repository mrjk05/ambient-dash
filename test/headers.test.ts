import { describe, expect, it } from 'vitest';
import { SECURITY_HEADERS } from '../src/security.js';
import headersFile from '../public/_headers?raw';
import indexHtml from '../public/index.html?raw';
import appJs from '../public/js/app.js?raw';
import renderJs from '../public/js/render.js?raw';
import bootJs from '../public/js/boot.js?raw';
// Vitest gives an empty string for CSS imported with ?raw, so the two style files are read from disk.
// @ts-expect-error node types are not installed on purpose; this only runs under Node in the tests.
const { readFileSync, readdirSync } = (await import('node:fs')) as { readFileSync(p: URL, e: string): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const appCss = readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8');
const themeCss = readFileSync(new URL('../public/css/theme.css', import.meta.url), 'utf8');
const PUBLIC = new URL('../public/', import.meta.url);
const publicFiles = readdirSync(PUBLIC, { recursive: true })
  .filter((f) => /\.(js|css|html|svg|webmanifest)$/.test(f))
  .map((f) => ({ f, text: readFileSync(new URL(f, PUBLIC), 'utf8') }));

// Static files get their headers from public/_headers. It must say the same as the Worker.
describe('public/_headers matches the Worker headers', () => {
  const text = headersFile;
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    it(k, () => expect(text).toContain(`${k}: ${v}`));
  }
  it('has no inline-script or unsafe allowances', () => {
    expect(text).not.toMatch(/unsafe-inline|unsafe-eval/);
  });
});

describe('static files hold no personal data and no inline code', () => {
  const html = indexHtml;
  it('index.html has no inline script, style attribute or handler', () => {
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/\sstyle=/);
    expect(html).not.toMatch(/\son[a-z]+=/);
  });
  it('browser code never uses innerHTML or document.write', () => {
    const scripts = publicFiles.filter((x) => x.f.endsWith('.js'));
    expect(scripts.map((x) => x.f)).toEqual(expect.arrayContaining(['js/page-kit.js', 'js/pages/countdown.js']));
    for (const { f, text } of scripts) {
      expect(text, f).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
    }
  });
});

describe('public files carry no personal data, and taps are wired to the stage', () => {
  it('no email address or calendar link in any public file', () => {
    for (const { f, text } of publicFiles) {
      expect(text, f).not.toMatch(/[\w.]+@[\w-]+\.\w+|\.ics\b|calendar\.google/i);
    }
  });
  it('the tap listener is on #stage, which has pointer cursor and touch-action manipulation', () => {
    expect(appJs).toMatch(/const stage = document\.getElementById\('stage'\);[\s\S]*\nstage\.addEventListener\('click'/);
    expect(appJs).not.toMatch(/document\.addEventListener\('click'/);
    expect(appCss).toMatch(/#stage\{[^}]*cursor:pointer[^}]*touch-action:manipulation/);
  });
  it('week hero label uses the hero ink at frame specificity', () => {
    expect(appCss).toContain('#frame .c1 .day-l .ds-label{color:var(--hero-ink)}');
  });
  it('page fetches time out after 20 s and the last reply is kept across reloads', () => {
    expect(appJs).toMatch(/FETCH_TIMEOUT_MS = 20000/);
    expect(appJs).toContain("sessionStorage.setItem('dash.last'");
    expect(appJs).toContain("sessionStorage.removeItem('dash.last'");
    expect(appJs).toMatch(/!lastLoadFailed\) location\.reload/);
  });
});
