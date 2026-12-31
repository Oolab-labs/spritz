'use strict';

// Preload bridge (contextIsolation:true). The renderer reaches the main-process
// libmpv addon and window/dialog services only through window.soda.*

const { contextBridge, ipcRenderer, webUtils } = require('electron'); // all available to a sandboxed preload

contextBridge.exposeInMainWorld('soda', {
  // 'darwin' or 'win32'. The page has no `process`: it needs this to know what a local path looks like here
  // (local-path.js) and which of the Mac-only routes (AirPlay) exist.
  platform: process.platform,
  player: {
    // url = absolute path or http(s) URL; opts.referer = optional Referer for hotlink-protected links
    load: (url, opts) => ipcRenderer.send('player:load', { url, referer: opts && opts.referer, forReceiver: opts && opts.forReceiver }), // forReceiver: the TV it goes on to
    openSite: (url, opts) => ipcRenderer.send('player:openSite', { url, forReceiver: opts && opts.forReceiver }), // yt-dlp resolve in main
    onNotice: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('player:notice', h); return () => ipcRenderer.removeListener('player:notice', h); },
    setProperty: (name, value) => ipcRenderer.send('player:setProperty', { name, value }),
    command: (...args) => ipcRenderer.send('player:command', { args }),
    playbackActive: (active) => ipcRenderer.send('player:playbackActive', { active }), // gates renderer background throttling

    play: () => ipcRenderer.send('player:setProperty', { name: 'pause', value: false }),
    pause: () => ipcRenderer.send('player:setProperty', { name: 'pause', value: true }),
    seek: (t) => ipcRenderer.send('player:setProperty', { name: 'time-pos', value: t }),
    stop: () => ipcRenderer.send('player:command', { args: ['stop'] }),
    setVolume: (frac) => ipcRenderer.send('player:setProperty', { name: 'volume', value: frac * 100 }), // ×100
    setMuted: (b) => ipcRenderer.send('player:setProperty', { name: 'mute', value: !!b }),
    addSubtitleFile: (p, opts) => { // select it immediately in mpv AND register it so casts carry it
      ipcRenderer.send('player:command', { args: ['sub-add', p, 'select'] });
      ipcRenderer.send('subtitle:external', { path: p, lang: opts && opts.lang, name: opts && opts.name });
    },
    onlineSubtitles: (src, lang) => ipcRenderer.invoke('subtitle:online', { src, lang }), // OpenSubtitles → {ok, srt, name|error}
    setSubDelay: (n) => ipcRenderer.send('player:setProperty', { name: 'sub-delay', value: n }),
    setHwdec: (mode) => ipcRenderer.send('player:setProperty', { name: 'hwdec', value: mode }),
    setShaders: (mode, say) => ipcRenderer.send('player:setShaders', { mode, say }), // Anime4K: 'A'|'B'|'C'|null; say: answer with a message
    setInterpolation: (on) => ipcRenderer.send('player:setInterpolation', { on }), // motion interpolation
    stat: () => ipcRenderer.invoke('player:stat'),
    mediaStats: () => ipcRenderer.invoke('player:mediaStats'), // stats overlay: codecs/bitrate/fps/drops

    // single event channel: {type:'property-change',name,value} | 'file-loaded' | 'end-file'
    onEvent: (cb) => {
      const h = (_e, ev) => cb(ev);
      ipcRenderer.on('player-event', h);
      return () => ipcRenderer.removeListener('player-event', h);
    }
  },

  fullscreen: {
    toggle: () => ipcRenderer.send('window:toggleFullScreen'),
    onChange: (cb) => {
      ipcRenderer.on('enter-full-screen', () => cb(true));
      ipcRenderer.on('leave-full-screen', () => cb(false));
    }
  },

  torrent: {
    add: (src) => ipcRenderer.send('torrent:add', { src }),
    prefetchSetting: (enabled, requireVpn, next) => ipcRenderer.send('torrent:prefetchSetting', { enabled: !!enabled, requireVpn: !!requireVpn, next: !!next }), // "You stopped here" prefetch, opt-in
    selectFile: (i, next) => ipcRenderer.send('torrent:selectFile', { index: i, next }), // next: the episode after it, or null
    cancel: () => ipcRenderer.send('torrent:cancel', {}),
    onMetadata: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('torrent:metadata', h); return () => ipcRenderer.removeListener('torrent:metadata', h); },
    onProgress: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('torrent:progress', h); return () => ipcRenderer.removeListener('torrent:progress', h); },
    onReady: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('torrent:ready', h); return () => ipcRenderer.removeListener('torrent:ready', h); },
    onWarning: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('torrent:warning', h); return () => ipcRenderer.removeListener('torrent:warning', h); },
    onError: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('torrent:error', h); return () => ipcRenderer.removeListener('torrent:error', h); }
  },
  airplay: {
    openPicker: () => ipcRenderer.send('airplay:openPicker'),
    showButton: (rect) => ipcRenderer.send('airplay:showButton', { rect }),
    hideButton: () => ipcRenderer.send('airplay:hideButton'),
    play: () => ipcRenderer.send('airplay:play'),
    pause: () => ipcRenderer.send('airplay:pause'),
    seek: (t) => ipcRenderer.send('airplay:seek', { t }),
    setVolume: (f) => ipcRenderer.send('airplay:setVolume', { f }),
    stop: () => ipcRenderer.send('airplay:stop'),
    rejoin: () => ipcRenderer.send('airplay:rejoin'), // the next episode follows the last one onto the TV
    mediaTracks: () => ipcRenderer.invoke('airplay:mediaTracks'), // {audio:[{name,selected}], subs:[...]}
    selectAudio: (i) => ipcRenderer.send('airplay:selectMedia', { kind: 'audio', index: i }),
    selectSubtitle: (i) => ipcRenderer.send('airplay:selectMedia', { kind: 'subs', index: i }), // -1 = off
    onEvent: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('airplay-event', h); return () => ipcRenderer.removeListener('airplay-event', h); }
  },
  diag: () => ipcRenderer.invoke('diag:get'), // live subsystem snapshot for the debug overlay
  cast: { // Google Cast (Chromecast / LG webOS)
    discover: (retry = false) => ipcRenderer.send('cast:discover', { retry: retry === true }),
    setManualHosts: (csv) => ipcRenderer.send('cast:manualHosts', { csv }), // user-entered TV IPs, probed alongside discovery
    load: (host) => ipcRenderer.send('cast:load', { host }),
    play: () => ipcRenderer.send('cast:play'),
    pause: () => ipcRenderer.send('cast:pause'),
    seek: (t) => ipcRenderer.send('cast:seek', { t }),
    setVolume: (f) => ipcRenderer.send('cast:setVolume', { f }),
    stop: () => ipcRenderer.send('cast:stop'),
    mediaTracks: () => ipcRenderer.invoke('cast:mediaTracks'), // {audio:[{id,name,selected}], subs:[...]}
    selectAudio: (id) => ipcRenderer.send('cast:selectTrack', { kind: 'audio', id }),
    selectSubtitle: (id) => ipcRenderer.send('cast:selectTrack', { kind: 'subs', id }), // -1 = off
    selectSourceAudio: (idx) => ipcRenderer.send('cast:setSourceAudio', { idx }), // MKV transport: re-cast with this audio language
    selectBurnSub: (subIdx) => ipcRenderer.send('cast:setBurnSub', { subIdx }), // bitmap sub: burn it in (subIdx>=0) or off (-1)
    setSubDelay: (delta) => ipcRenderer.send('cast:subDelay', { delta }), // MKV cast: shift sideloaded subtitle timing by ±delta seconds
    onEvent: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('cast-event', h); return () => ipcRenderer.removeListener('cast-event', h); }
  },
  // Now Playing / media keys (Control Center, hardware keys, AirPods)
  media: {
    onCommand: (cb) => ipcRenderer.on('media-command', (_e, ev) => cb(ev)),
    update: (info) => ipcRenderer.send('nowplaying:update', info),
    clear: () => ipcRenderer.send('nowplaying:clear')
  },
  onToast: (cb) => ipcRenderer.on('toast', (_e, p) => cb(p.message)), // non-disruptive status
  // "open with Spritz" / magnet / CLI → renderer
  onOpenSource: (cb) => { ipcRenderer.on('open-source', (_e, p) => cb(p.src)); ipcRenderer.send('renderer:ready'); },
  fsSiblings: (path) => ipcRenderer.invoke('fs:siblings', { path }), // play-next-episode
  thumbAt: (src, time, consumer = 'preview') => ipcRenderer.invoke('thumb:at', { src, time, consumer }), // scrubber thumbnail
  sponsorSegments: (videoId) => ipcRenderer.invoke('sponsorblock:get', { videoId }), // SponsorBlock
  parsePlaylist: (path) => ipcRenderer.invoke('playlist:parse', { path }), // .m3u/.pls/IPTV
  history: { // resume positions / recents (keyed by original source)
    get: (src) => ipcRenderer.invoke('history:get', { src }),
    save: (src, pos, dur, title, left) => ipcRenderer.send('history:save', { src, pos, dur, title, left: !!left }), // left: the film is being left there
    remove: (src, finished) => ipcRenderer.send('history:remove', { src, finished: !!finished }), // finished: it ran to its end
    recents: (n) => ipcRenderer.invoke('history:recents', { n })
  },
  credits: { // where a film's credits start (seconds, or null), and word that some were just found
    at: (src, dur, title) => ipcRenderer.invoke('credits:at', { src, dur, title }),
    onFound: (cb) => { const h = () => cb(); ipcRenderer.on('credits:found', h); return () => ipcRenderer.removeListener('credits:found', h); }
  },
  prefs: { // per-show audio/subtitle language memory (keyed by the show folder)
    get: (key) => ipcRenderer.invoke('pref:get', { key }),
    save: (key, pref) => ipcRenderer.send('pref:save', { key, pref })
  },
  dlna: { // DLNA / UPnP "play to"
    discover: (retry = false) => ipcRenderer.send('dlna:discover', { retry: retry === true }),
    load: (location) => ipcRenderer.send('dlna:load', { location }),
    play: () => ipcRenderer.send('dlna:play'),
    pause: () => ipcRenderer.send('dlna:pause'),
    seek: (t) => ipcRenderer.send('dlna:seek', { t }),
    setVolume: (f) => ipcRenderer.send('dlna:setVolume', { f }),
    stop: () => ipcRenderer.send('dlna:stop'),
    onEvent: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('dlna-event', h); return () => ipcRenderer.removeListener('dlna-event', h); }
  },
  menu: { onAction: (cb) => ipcRenderer.on('menu-action', (_e, a) => cb(a)) },
  dialog: { openFile: (opts) => ipcRenderer.invoke('dialog:openFile', opts) },
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    close: () => ipcRenderer.send('window:close'),
    setTitle: (title) => ipcRenderer.send('window:setTitle', { title }),
    beginDrag: () => ipcRenderer.send('window:beginDrag'),
    dragTo: (dx, dy) => ipcRenderer.send('window:dragTo', { dx, dy }),
    toggleFloat: () => ipcRenderer.send('window:toggleFloat'),
    toggleMini: () => ipcRenderer.send('window:toggleMini'),
    // Windows draws no title bar and no menu bar for this window, so the page's own buttons ask for these.
    toggleMaximize: () => ipcRenderer.send('window:toggleMaximize'),
    showMenu: (x, y) => ipcRenderer.send('window:showMenu', { x, y }), // the application menu, opened at this point of the window (CSS pixels)
    onMaximized: (cb) => { const h = (_e, p) => cb(!!(p && p.on)); ipcRenderer.on('window-maximized', h); return () => ipcRenderer.removeListener('window-maximized', h); }
  },
  power: {
    block: () => ipcRenderer.send('power:block'),
    unblock: () => ipcRenderer.send('power:unblock')
  },

  // Spritz Receiver — a television running Spritz's own receiver, rather than someone else's.
  //
  // The renderer deals in receiver IDS and user actions only. It is never handed a credential, never
  // handed a pairing code, and cannot reach the trust store: every call below is a request to the
  // main process, which stays the sole holder of authority. UI visibility is not access control.
  receiver: {
    list: () => ipcRenderer.invoke('receiver:list'),          // [{id, name, status, playback}]
    revealInstaller: () => ipcRenderer.invoke('receiver:revealInstaller'), // {ok, name|why}
    macAddress: () => ipcRenderer.invoke('receiver:macAddress'), // this Mac's LAN address, or null
    pending: () => ipcRenderer.invoke('receiver:pending'),    // televisions waiting to be paired
    // The code the human is reading off their television. Not a secret, and it authenticates
    // nothing — it only proves the person can see both screens. See receiver-registry.
    pair: (code) => ipcRenderer.invoke('receiver:pair', { code }),
    forget: (receiverId) => ipcRenderer.invoke('receiver:forget', { receiverId }),
    play: (receiverId, opts) => ipcRenderer.invoke('receiver:play', { receiverId, startSec: opts && opts.startSec, subLang: opts && opts.subLang, audioLang: opts && opts.audioLang, req: opts && opts.req }),
    command: (receiverId, command, arg) => ipcRenderer.invoke('receiver:command', { receiverId, command, arg }),
    // "You stopped here": the film now playing on this TV, by its history key (main/receiver-last.js).
    noteLast: (receiverId, key, title, next, pack) => ipcRenderer.send('receiver:note-last', { receiverId, key, title, next, pack }),
    // Settings, "Continue watching on the TV": on, each TV lists what it played; off, only the last film.
    continueSetting: (on) => ipcRenderer.send('receiver:continue-setting', { on: !!on }),
    stillsSetting: (on) => ipcRenderer.send('receiver:stills-setting', { on: !!on }), // "Show pictures from films on the TV's home screen"
    // targets | pairing | position | error
    onEvent: (cb) => {
      const h = (_e, ev) => cb(ev);
      ipcRenderer.on('receiver-event', h);
      return () => ipcRenderer.removeListener('receiver-event', h);
    }
  },

  pathForFile: (file) => webUtils.getPathForFile(file), // drag-drop → absolute path
  // Magnet/link auto-paste. The clipboard is read in the main process: a sandboxed preload cannot touch it.
  readClipboard: () => ipcRenderer.invoke('clipboard:readText').then((t) => String(t || ''), () => ''),
  vpnStatus: () => ipcRenderer.invoke('vpn:status'), // {active, name} — kill-switch check
  // Windows: {handler, ours, known} for magnet links, and the Settings button that asks for them ({..., settings}).
  magnet: { status: () => ipcRenderer.invoke('magnet:status'), claim: () => ipcRenderer.invoke('magnet:claim') }
});
