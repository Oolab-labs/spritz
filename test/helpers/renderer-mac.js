'use strict';
// The renderer's open, stop, end and TV-request functions run together as written. Anything they touch that is not set
// here is an inert stub, so a test drives them the way mpv, the viewer and the TV do.
let TvRequest = null; try { TvRequest = require('../../src/renderer/tv-request'); } catch (e) {}
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../../src/renderer/renderer.js'), 'utf8');

function fn(name) {
  const at = src.search(new RegExp('^(async )?function ' + name + '\\(', 'm'));
  assert.notEqual(at, -1, name);
  const line = src.slice(at, src.indexOf('\n', at));
  return /\}$/.test(line) ? line : src.slice(at, src.indexOf('\n}\n', at) + 2); // a one-line function, or a block
}
const stub = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : stub, apply: () => stub, set: () => true });
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
const FILM = '/films/F.mkv';

function mac(saved) {
  const plays = [], loads = [], handOffs = [], answers = [], commands = [];
  let release = null, held = false;
  const vars = {
    currentKey: null, currentTitle: '', resumeReady: false, resumeFloor: 0, pendingResume: null, pendingFresh: null, filmOpening: false,
    engine: 'mpv', sourceIntent: 0, folderIntent: 0, playbackTargetIntent: 0, receiverSelection: 0, receiverAdvanceId: null,
    activeReceiver: null, torrentActive: false, torrentQueue: [], torrentIdx: -1, torrentBase: null, statsTimer: null,
    mpvLive: false, replacingLive: false, upNext: null, castWatchdog: null, handBackNote: null, skipSponsors: false, settings: {}, playQueue: [], qIndex: -1,
    detachedQueueSource: null, advancing: false, STOPPED_ON_TV: 'stopped-on-tv', undefined, document: stub, window: stub,
    st: { paused: true, ended: false, loaded: false, currentTime: 0, duration: 0, subDelay: 0, audioDelay: 0 },
    receiverTargets: [{ id: 'lg', name: 'LG', status: 'online' }],
    SpritzEpisodeKey: require('../../src/renderer/episode-key'),
    SpritzLocalPath: require('../../src/renderer/local-path'), PLATFORM: '',
    isTorrentSrc: () => false, isPlaylistFile: () => false, youtubeId: () => null, isDirectMedia: () => true, receiverSubLang: async () => undefined,
    tvRequest: TvRequest ? TvRequest.create((id, a) => answers.push(Object.assign({ to: id }, a))) : stub,
    SpritzTvRequest: TvRequest || stub,
    soda: new Proxy({
      history: new Proxy({ get: async () => { if (held) await new Promise((r) => { release = r; }); return saved; } }, { get: (t, k) => t[k] || stub }),
      player: new Proxy({ load: (s, o) => { loads.push(s); handOffs.push(o && o.forReceiver); } }, { get: (t, k) => t[k] || stub }),
      receiver: new Proxy({ command: async (...a) => { commands.push(a); return { ok: true }; }, play: async (id, o) => { plays.push({ id, start: o && o.startSec, loaded: vars.st.loaded }); return vars.playFails ? { ok: false, why: 'no' } : { ok: true, mediaId: 'm' }; } }, { get: (t, k) => t[k] || stub })
    }, { get: (t, k) => t[k] || stub })
  };
  const scope = new Proxy(vars, {
    has: () => true,
    get: (t, k) => k === Symbol.unscopables ? undefined : k in t ? t[k] : k in globalThis ? globalThis[k] : stub,
    set: (t, k, v) => { t[k] = v; return true; }
  });
  for (const n of ['subtitleOwner', 'ownsSubtitle', 'titleFromSrc', 'maybeOfferResume', 'open', 'stop', 'routeSource', 'handOffTo', 'dispatch', 'onEnded', 'showEnded',
    'carryOnFromTv', 'receiverStopped', 'continueOnReceiver', 'playOnReceiver', 'tvEpisode', 'tvEpisodePick', 'tvUpNextChoice'].concat(['tvFilmBusy', 'torrentFailed', 'tvCancel'].filter((n) => src.includes('function ' + n + '(')))) vars[n] = new Function('scope', 'with (scope) { return (' + fn(n) + '); }')(scope);
  return { vars, plays, loads, handOffs, answers, commands, hold: () => { held = true; }, release: () => { held = false; release(); },
    loaded: () => { vars.st.duration = 1540; vars.dispatch({ type: 'file-loaded' }); },
    tv: (resume, key, title) => vars.carryOnFromTv({ receiverId: 'lg', key: key || FILM, title: title || 'F', resume }) };
}

module.exports = { mac, settle, FILM };
