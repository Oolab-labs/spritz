/* "Can't play" in plain words (step 4 of the TV app plan; mockups tv-redesign/polish-round `cantplay-format`,
 * `cantplay-stopped`). The player's error number means nothing on a sofa, so the screen says which of two things
 * happened: the film never got going, or it broke part of the way in, and then where. The number still goes to the
 * Mac. Text only. Pure and ES5 (the LG's engine is old), tested in node. */
(function (root) {
  'use strict';
  /* A film that had shown this much picture broke part of the way in; before that it never got going. */
  var PLAYED_SEC = 10;
  function clock(sec) {
    var s = Math.floor(sec), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }
  /* played: seconds of the film shown in this load, null when not known. at: the film's own time where it stopped.
   * again: the screen has a Try again button (the Mac knows the word), so the words may name it. */
  function view(played, at, again) {
    if (typeof played === 'number' && played >= PLAYED_SEC) {
      return { kind: 'stopped', eyebrow: 'The film stopped',
        lines: ['Something went wrong part of the way in.',
          typeof at === 'number' && at >= 1 ? (again ? 'Try again' : 'Go back') + ' to carry on from ' + clock(at) + '.' : (again ? 'Try again to carry on.' : 'Go back to play it again.')] };
    }
    return { kind: 'format', eyebrow: 'This TV can\u2019t play it',
      lines: ['It\u2019s in a format this TV doesn\u2019t support.', 'You can still watch it on your Mac.'] };
  }
  var api = { view: view, clock: clock, PLAYED_SEC: PLAYED_SEC };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzCantPlay = api;
})(typeof window !== 'undefined' ? window : this);
