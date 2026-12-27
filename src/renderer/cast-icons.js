(function (root) {
  'use strict';

  /* Cast icons, Direction B "device + badge" (approved 2026-12, assessment-2026-12/cast-icons).
   *
   * One fixed device frame (x3-21, y4-18, rx 2) with its bottom-right corner left open, and an 8x8 badge zone
   * (x14-22, y14-22) that says the route (AirPlay triangle, Cast waves, DLNA nodes, Spritz bubbles) or the state
   * (send arrow, searching dots, lock, !, check, magnifier, stop). The frame never moves, so nothing jumps when the
   * route or state changes. Casting lights the screen at 28%; offline dashes the frame; a failed route strikes its
   * badge. Stroke 1.5, and 1 on the 78px overlay glyph.
   *
   * currentColor only: the colour comes from the CSS around the icon (--text at rest, --text-strong while casting,
   * --error-text for errors). No blue and no glow on icons; blue stays for progress and primary buttons.
   *
   * Motion is CSS (classes ci-breathe / ci-dot / ci-spin in player.css), not SMIL, so Reduce Motion stops it.
   * Every string here is a constant: nothing from a TV, a file or the network is ever put into the markup. */

  var FRAME = '<path class="ci-frame" d="M11.5 18H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5.5"/>';
  var FRAME_DASHED = '<path class="ci-frame" d="M11.5 18H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5.5" stroke-dasharray="2.2 2.6"/>';
  var LIT = '<path class="ci-lit" d="M6 7h12v4h-3a4 4 0 0 0-4 4H6z" fill="currentColor" stroke="none" opacity=".28"/>';
  var STRIKE = '<path class="ci-strike" d="M21.6 13.4l-7.2 7.2"/>';

  var BADGE = {
    send: '<path d="M15 21l5.6-5.6"/><path d="M16.4 15h4.6v4.6"/>',
    airplay: '<path d="M18 15l3.5 5.25h-7z" fill="currentColor"/>',
    cast: '<circle cx="14.6" cy="21.4" r="1.05" fill="currentColor" stroke="none"/><path d="M14.6 18.4a3 3 0 0 1 3 3"/><path d="M14.6 15a6.4 6.4 0 0 1 6.4 6.4"/>',
    dlna: '<path d="M18 15.6V18M15 20.4V18h6v2.4"/><circle cx="18" cy="14.9" r="1.3" fill="currentColor" stroke="none"/>'
      + '<circle cx="15" cy="20.9" r="1.3" fill="currentColor" stroke="none"/><circle cx="21" cy="20.9" r="1.3" fill="currentColor" stroke="none"/>',
    receiver: '<circle cx="16.4" cy="19.4" r="2.2"/><circle cx="20.6" cy="15.4" r="1.15" fill="currentColor" stroke="none"/>'
      + '<circle cx="21" cy="20.6" r=".85" fill="currentColor" stroke="none"/>',
    searching: '<circle class="ci-dot" cx="15" cy="18.2" r="1.1" fill="currentColor" stroke="none"/>'
      + '<circle class="ci-dot ci-d1" cx="18" cy="18.2" r="1.1" fill="currentColor" stroke="none"/>'
      + '<circle class="ci-dot ci-d2" cx="21" cy="18.2" r="1.1" fill="currentColor" stroke="none"/>',
    error: '<path d="M18 14.6v3.9"/><path d="M18 21.2h.01"/>',
    lock: '<rect x="14.75" y="17.6" width="6.5" height="4.4" rx="1"/><path d="M16.25 17.6v-1.4a1.75 1.75 0 0 1 3.5 0v1.4"/>',
    none: '<circle cx="17.3" cy="17.3" r="2.6"/><path d="M19.2 19.2L21.6 21.6"/>',
    finished: '<path d="M14.8 18.3l2.1 2.1 4.3-4.3"/>',
    stopped: '<rect x="15" y="15" width="6" height="6" rx="1.2" fill="currentColor" stroke="none"/>',
    update: '<path d="M18 21.5v-6.5"/><path d="M15.3 17.6L18 14.9l2.7 2.7"/>',
  };

  // Glyphs that are not a device: controls and severities, on the same 24 grid and stroke.
  var PLAIN = {
    'stop': { body: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.75" fill="currentColor" stroke="none"/>' },
    'return-mac': { body: '<path d="M5 16V7a1.5 1.5 0 0 1 1.5-1.5h11A1.5 1.5 0 0 1 19 7v9"/><path d="M2.5 18.5h19"/><path d="M12 8.5v5"/><path d="M9.75 11.25L12 13.5l2.25-2.25"/>' },
    'play': { body: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>' },
    'retry': { body: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.6 4.4v3.8h-3.8"/>' },
    'chevron': { body: '<path d="M9.5 6.5l5.5 5.5-5.5 5.5"/>', stroke: 1.75 },
    'check': { body: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', stroke: 1.75 },
    'help': { body: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.5a2.5 2.5 0 0 1 4.9.7c0 1.7-2.5 2.2-2.5 3.8"/><path d="M12 17h.01"/>' },
    'toast-error': { body: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.25"/><path d="M12 16.5h.01"/>' },
    'toast-warning': { body: '<path d="M10.3 4.2L2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4"/><path d="M12 17h.01"/>' },
    'toast-info': { body: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.5h.01"/>' },
    'toast-success': { body: '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.7 2.7L16 9.7"/>' },
  };

  // The button's name says AirPlay on the Mac only: Windows has none (platform-words.js).
  var W = (typeof module !== 'undefined' && module.exports) ? require('./platform-words') : root.SpritzPlatformWords;

  var ROUTES = ['airplay', 'cast', 'dlna', 'receiver'];
  // The window's playback engine -> the route it casts over.
  var ENGINE_ROUTE = { airplay: 'airplay', chromecast: 'cast', dlna: 'dlna', receiver: 'receiver' };

  function wrap(body, stroke, extraClass) {
    return '<svg class="ci' + (extraClass ? ' ' + extraClass : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'
      + (stroke || 1.5) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + body + '</svg>';
  }

  /* device(badge, opts): the frame plus one badge.
   *   lit      the screen glows at 28% (casting / playing there)
   *   offline  dashed frame, badge at half strength
   *   failed   badge dimmed and struck through (the route did not connect last time)
   *   breathe  only the badge breathes (connecting); CSS runs it and Reduce Motion stops it
   *   stroke   1.5 by default, 1 for the 78px overlay */
  function device(badge, opts) {
    opts = opts || {};
    var b = BADGE[badge];
    if (b === undefined) throw new Error('unknown cast badge: ' + badge);
    var badgeMarkup = opts.failed ? '<g class="ci-badge" opacity=".45">' + b + '</g>' + STRIKE
      : opts.offline ? '<g class="ci-badge" opacity=".5">' + b + '</g>'
      : '<g class="ci-badge' + (opts.breathe ? ' ci-breathe' : '') + '">' + b + '</g>';
    return wrap((opts.lit ? LIT : '') + (opts.offline ? FRAME_DASHED : FRAME) + badgeMarkup, opts.stroke,
      'ci-device' + (opts.lit ? ' ci-lit-on' : ''));
  }

  function plain(name) {
    var g = PLAIN[name];
    if (!g) throw new Error('unknown icon: ' + name);
    return wrap(g.body, g.stroke, 'ci-' + name);
  }

  /* The toolbar Cast button, from what the window is doing. Earlier entries win:
   *   error (a cast or discovery just failed) > casting (which route) > a TV waiting to pair > searching > idle.
   * It is never hidden for casting: while a film plays on a TV the button shows where, and opens the menu.
   * s.platform ('win32' or not) is whose words the label uses. Left out, it is where the page runs. */
  function toolbarState(s) {
    s = s || {};
    var say = function (label) { return W.say(label, s.platform); };
    if (s.error) return { name: 'error', svg: device('error'), label: say('Cast or AirPlay: the last attempt failed') };
    var route = ENGINE_ROUTE[s.engine];
    if (route) return { name: 'active-' + route, svg: device(route, { lit: true }), label: 'Casting with ' + routeName(route) + '. Choose a device' };
    if (s.attention) return { name: 'attention', svg: device('lock'), label: say('A TV is waiting to pair. Cast or AirPlay') };
    if (s.discovering) return { name: 'discovering', svg: device('searching'), label: say('Cast or AirPlay (searching for TVs)') };
    return { name: 'idle', svg: device('send'), label: say('Cast or AirPlay') };
  }

  function routeName(route) {
    return { airplay: 'AirPlay', cast: 'Google Cast', dlna: 'DLNA', receiver: 'Spritz Receiver' }[route] || 'a TV';
  }

  // A cast-menu row's leading icon. kind is a describeRoutes kind ('chromecast' | 'dlna') or a route name.
  function rowIcon(kind, state) {
    var route = kind === 'chromecast' ? 'cast' : kind;
    if (ROUTES.indexOf(route) < 0) throw new Error('unknown route: ' + kind);
    return device(route, { failed: state === 'failed', offline: state === 'offline', lit: state === 'playing' });
  }

  // The 78px overlay glyph for one route: route badge (breathes while connecting via the overlay's class),
  // plus the finished and error badges, which the overlay's state classes swap in. One frame for all of them.
  function overlayGlyph(route) {
    if (ROUTES.indexOf(route) < 0) throw new Error('unknown route: ' + route);
    return device(route, { stroke: 1 });
  }
  function overlayStateGlyph(state) {
    if (state !== 'finished' && state !== 'error') throw new Error('unknown overlay state: ' + state);
    return device(state, { stroke: 1 });
  }

  // Every named icon, for the static slots in index.html (data-icon="…") and for tests.
  function svg(name) {
    if (PLAIN[name]) return plain(name);
    var m = /^(airplay|cast|dlna|receiver)(?:-(failed|offline|playing))?$/.exec(name);
    if (m) return rowIcon(m[1], m[2]);
    m = /^device-(send|searching|lock|none|error|finished|stopped|update)$/.exec(name);
    if (m) return device(m[1]);
    if (name === 'device-empty') return device('receiver', { offline: true });
    throw new Error('unknown icon: ' + name);
  }

  var api = { svg: svg, device: device, toolbarState: toolbarState, rowIcon: rowIcon, overlayGlyph: overlayGlyph,
    overlayStateGlyph: overlayStateGlyph, routeName: routeName, ROUTES: ROUTES, ENGINE_ROUTE: ENGINE_ROUTE,
    NAMES: Object.keys(PLAIN).concat(ROUTES, ROUTES.map(function (r) { return r + '-failed'; }),
      ['receiver-offline', 'receiver-playing', 'device-send', 'device-searching', 'device-lock', 'device-none',
        'device-error', 'device-finished', 'device-stopped', 'device-update', 'device-empty']) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzCastIcons = api;
})(typeof window !== 'undefined' ? window : this);
