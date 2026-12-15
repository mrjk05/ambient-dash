// "How it feels" words. EDIT THIS FILE to change the words or the limits. No logic lives here.
//
// Inputs (all must be known, or no line is shown):
//   T = air temperature (degrees C)      A = apparent temperature (degrees C)
//   D = dew point (degrees C)            W = wind speed (km/h)
//
// Rules are checked from the top. The FIRST rule that matches wins.
// A rule matches when every limit it lists is true. Limits you leave out are ignored.
//   tMin / tMax : T >= tMin  /  T < tMax
//   aMin / aMax : A >= aMin  /  A < aMax
//   dMin / dMax : D >= dMin  /  D < dMax
//   wMin / wMax : W >= wMin  /  W < wMax
// The last rule has no limits, so a phrase always comes back.
//
// WHERE THE LIMITS COME FROM
// - Dew point (humid rules: 15, 18, 21):
//     US National Weather Service comfort guide, 55 and 65 taken as degrees F (about 13 and 18 C):
//     https://www.weather.gov/arx/why_dewpoint_vs_humidity
//     Wikipedia, Dew point: discomfort often starts above 15 C, about 20 C is sticky for almost
//     everyone, above 21 C is oppressive: https://en.wikipedia.org/wiki/Dew_point
// - Wind (29 km/h): Beaufort force 5, "fresh breeze", starts at 29 km/h:
//     https://en.wikipedia.org/wiki/Beaufort_scale
// - Heat limits (26, 32, 38 on A): borrowed from the UTCI heat stress bands:
//     https://pmc.ncbi.nlm.nih.gov/articles/PMC5201358/table/ijerph-13-01217-t002
//     UTCI is a related but different index from apparent temperature, so this is an approximation.
// - OUR OWN JUDGEMENT, no standard: the dry-heat rules (D<10, T>=29 and T>=35), the cold-side limits
//     (5, 11, 17, 21 on A), the minimum T on the humid rules (26, 22, 23), the windy A limits
//     (10, 18, 26), and all the wording.

export const FEEL_RULES = [
  // Danger first: always wins. (UTCI "strong heat stress" starts at 32 and "very strong" at 38.)
  { aMin: 38, text: 'Feels dangerously hot' },

  // Humid (dew point is high)
  { dMin: 21, tMin: 26, text: 'Feels oppressive and sticky' },
  { dMin: 18, tMin: 22, text: 'Feels muggy and sticky' },
  { dMin: 15, tMin: 23, text: 'Feels a bit humid' },

  // Dry and hot (dew point is low). Our own judgement.
  { dMax: 10, tMin: 35, text: 'Feels very hot and dry' },
  { dMax: 10, tMin: 29, text: 'Feels dry and hot' },

  // Windy (29 km/h or more, Beaufort 5), by apparent temperature
  { wMin: 29, aMax: 10, text: 'Feels freezing in the wind' },
  { wMin: 29, aMax: 18, text: 'Feels cold and windy' },
  { wMin: 29, aMax: 26, text: 'Feels fresh and windy' },
  { wMin: 29, text: 'Feels warm and windy' },

  // Everything else, by apparent temperature
  { aMax: 5, text: 'Feels freezing' },
  { aMax: 11, text: 'Feels cold' },
  { aMax: 17, text: 'Feels cool' },
  { aMax: 21, text: 'Feels mild' },
  { aMax: 26, text: 'Feels nice' },
  { aMax: 32, text: 'Feels warm' },
  { aMax: 38, text: 'Feels hot' },
  { text: 'Feels dangerously hot' },
];
