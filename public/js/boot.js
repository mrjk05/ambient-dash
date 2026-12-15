// Runs before first paint (external file, so the CSP needs no inline script).
// Applies the last theme (or a ?theme= override) so a night start does not flash bright.
(function () {
  var root = document.documentElement;
  root.className += ' notrans';
  var theme = null;
  var m = /[?&]theme=(eink|slate)(?:&|$)/.exec(location.search);
  if (m) theme = m[1];
  if (!theme) {
    try { theme = localStorage.getItem('dash.theme'); } catch (e) { theme = null; }
  }
  if (theme !== 'eink' && theme !== 'slate') {
    // Nothing remembered: guess from the home clock (6:00 to 19:30 is day).
    var mins = 12 * 60;
    var tz;
    try { tz = localStorage.getItem('dash.tz') || undefined; } catch (e) { tz = undefined; }
    try {
      var p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).format(new Date()).split(':');
      mins = (+p[0]) * 60 + (+p[1]);
    } catch (e) { /* keep noon */ }
    theme = mins >= 360 && mins < 1170 ? 'eink' : 'slate';
  }
  root.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'slate' ? '#1d2023' : '#E9E7DF');
})();
