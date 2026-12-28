'use strict';

// Lint config. Deliberately narrow: this repo has ~250KB of working, heavily-commented code that
// nobody is going to restyle, so style rules are off and only rules that catch REAL defects are on.
// A lint run that reports 4,000 quote-style complaints gets ignored, and then it catches nothing.
//
// The three process boundaries have genuinely different globals — main is Node, renderer is a
// browser with no Node at all (contextIsolation), preload is both — so they are configured
// separately. Getting this wrong is itself a bug class: referencing `require` in the renderer
// throws at runtime, and only the right globals list will flag it.

const globals = require('globals');

const rules = {
  // --- real defects ---
  'no-undef': 'error',                 // catches renderer code reaching for Node, and typos
  'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-duplicate-case': 'error',
  'no-unreachable': 'error',
  'no-fallthrough': 'error',
  'no-cond-assign': 'error',
  'no-constant-condition': ['error', { checkLoops: false }],
  'no-self-assign': 'error',
  'no-self-compare': 'error',
  'no-unsafe-negation': 'error',
  'no-unsafe-finally': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'no-await-in-loop': 'off',           // deliberate in several sequential device probes
  // Async correctness — the buffering-ring bug was exactly this class of mistake: state read
  // before an await, acted on after, by which time events had already changed it.
  'no-async-promise-executor': 'error',
  // ERROR. All five pre-existing hits were reviewed rather than bulk-silenced: four were benign
  // (a check-and-set mutex, a function-local accumulator behind that same mutex, a module-cached
  // import memo, and an intended last-write-wins) and each carries an inline disable naming the
  // reason; the fifth was real and is fixed. Nothing is suppressed blindly, so a hit now means
  // NEW code with this defect — which is the one that cost a day. Fail on it.
  'require-atomic-updates': 'error',
  // OFF: every hit is `return resolve(x)` used as an early exit. The return value is discarded and
  // the idiom is used consistently throughout main.js. Real rule, no real defects here.
  'no-promise-executor-return': 'off',
  // --- style: off on purpose (see header) ---
  'no-empty': 'off',                   // `catch (e) {}` is used throughout as deliberate best-effort
};

module.exports = [
  {
    ignores: ['node_modules/**', 'native/**/build/**', 'dist/**', 'out/**', 'vendor/**', 'bin/**'],
  },
  {
    // Main process: Node, CommonJS.
    files: ['src/main/**/*.js', 'test/**/*.js', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules,
  },
  {
    // Preload: Node require + a browser-ish window, bridging the two.
    files: ['src/preload/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...globals.node, ...globals.browser },
    },
    rules,
  },
  {
    // The website: browser only. releases.js is loaded before the others, and a test loads it in Node.
    files: ['site/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      globals: { ...globals.browser, module: 'readonly', newest: 'writable', counts: 'writable', visitorSystem: 'writable', fetchReleases: 'writable' },
    },
    rules: { ...rules, 'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^fetchReleases$' }] },
  },
  {
    // Renderer: browser only. No require, no process, no Buffer — contextIsolation is on and
    // nodeIntegration is off, so anything Node-shaped here is a runtime crash waiting to happen.
    files: ['src/renderer/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      // SpritzCastRoutes comes from cast-routes.js, loaded before renderer.js.
      globals: { ...globals.browser, soda: 'readonly', SpritzCastRoutes: 'readonly', SpritzCastIcons: 'readonly', SpritzRouteHints: 'readonly', SpritzDiscoveryStatus: 'readonly', SpritzTorrentStatus: 'readonly', SpritzPackOrder: 'readonly', SpritzEpisodeKey: 'readonly', SpritzTvRequest: 'readonly', SpritzLocalPath: 'readonly', SpritzPlatformWords: 'readonly' },
    },
    rules,
  },
  {
    // cast-routes.js is a UMD module: a browser global in the app, `module.exports` under node --test.
    // The `typeof module` guard is the whole reason it may name `module`; nothing else in the renderer may.
    files: ['src/renderer/cast-routes.js', 'src/renderer/cast-icons.js', 'src/renderer/route-hints.js', 'src/renderer/discovery-status.js', 'src/renderer/torrent-status.js', 'src/renderer/episode-key.js', 'src/renderer/pack-order.js', 'src/renderer/tv-request.js', 'src/renderer/local-path.js', 'src/renderer/platform-words.js'],
    languageOptions: { globals: { module: 'writable', require: 'readonly' } },
  },
  {
    // The GitHub Pages site: a plain browser script. Without this block it matched nothing above,
    // so `eslint .` parsed it with no rules and passed whatever it said.
    files: ['site/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      globals: { ...globals.browser },
    },
    rules,
  },
  {
    // Release gates (verify-package, preflight-dist, audit-gate) and dev tools: Node, CommonJS. Like
    // site/ before it, these matched no block, so `eslint .` parsed them as ES modules with zero rules.
    files: ['build/**/*.js', 'tools/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules,
  },
  {
    // These drive an Electron window and pass functions into it (executeJavaScript, page callbacks),
    // so they name DOM globals as well as Node's. Scoped to these files so the other gates still get
    // a no-undef error if they reach for `document`.
    files: ['build/check-layout.js', 'build/render-mac-icon.js', 'build/render-receiver-icons.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // The icon drawing is read as text and run inside the render window: a browser script, not Node.
    files: ['build/receiver-art/**/*.js'],
    languageOptions: {
      ecmaVersion: 5,
      sourceType: 'script',
      globals: { ...globals.browser },
    },
  },
  {
    // The TV receiver: classic <script> tags on webOS Chromium versions nobody has tested (docs/lg-tv-app.md),
    // written in plain ES5 on purpose. ecmaVersion 5 makes newer syntax a parse error here instead of
    // a blank screen on an older TV. `module` is for the UMD guard that lets node --test require them.
    // ecmaVersion 5 also drops the ES2015+ built-in globals, so the two the receiver does use are
    // named here: Uint8Array (hmac.js) and Intl (track-menu.js, behind a typeof check).
    files: ['webos-receiver/**/*.js'],
    languageOptions: {
      ecmaVersion: 5,
      sourceType: 'script',
      globals: { ...globals.browser, module: 'writable', Uint8Array: 'readonly', Intl: 'readonly' },
    },
    rules,
  },
];
