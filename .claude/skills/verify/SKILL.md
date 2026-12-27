---
name: verify
description: Check a Spritz change end to end before calling it done. Use after any change to src/, webos-receiver/, native/, build/ or test/, and before opening or updating a pull request.
---

# Verify a Spritz change

Work through the steps in order. Report what each one showed, including the ones you could not run.

## 1. See the fault, then see it gone

Write a test that drives the app the way a person would, and run it with and without the fix. A test that passes both
ways proves nothing.

Commit the fix and its test, then put the old source back without touching the test:

```sh
git diff --name-status origin/main...HEAD -- src webos-receiver native build   # what the fix is made of
git checkout "$(git merge-base origin/main HEAD)" -- src/main/<file>.js        # one changed file, as it was
node --test $(grep -lE "/<file>(\.js)?['\"]" test/*.test.js) test/<name>.test.js   # must fail, for the reason you expect
git checkout HEAD -- src/main/<file>.js         # the fix is back
```

- Do it **one file at a time**. A file whose removal breaks no test is untested: add a test, or say so in the report.
- A file the fix adds did not exist before, so a test that loads it directly shows nothing. Test what calls it.
- Finish with `git status`: it must be clean.

Pick the widest test setup that runs the code you changed:

| Changed | Setup | What runs for real |
|---|---|---|
| Playing or casting: the window, the preload, `main.js` | `test/helpers/mac-app.js` (`macApp`) | Those three. `cast.js`, `dlna.js`, `lanserver.js`, `torrent.js` and `receiver-service.js` are stand-ins there, so it cannot test them |
| `cast.js` | As in `test/cast-dead-connection.test.js` | `cast.js`, with a pretend Google Cast library |
| `dlna.js` | `test/fake-devices.js`, as in `test/cast-dlna.test.js` | `dlna.js`, with a pretend TV on the network (needs a LAN address) |
| `receiver-service.js` | `test/helpers/receiver-mac.js` | The service, on a real socket |
| `lanserver.js`, subtitles, anything given to ffmpeg | Load the real module, and run ffmpeg on a small file you make | That module and ffmpeg |
| The window alone | `test/helpers/mac-window.js` | The page and its scripts |
| The TV app alone | `test/helpers/tv-page.js` | The TV page and its scripts |
| The TV app and the Mac together | `test/helpers/tv-with-mac.js` | Both ends of Spritz Receiver |

Many older tests cut single functions out of the source. Prefer the setups above for new ones.

## 2. Go round the routes

A change to playing, seeking, pausing, tracks or "next" must hold on every route it touches: on the Mac, AirPlay,
Google Cast, DLNA, Spritz Receiver. For each one ask:

- What if the film is paused, has ended, or is still opening?
- What if another film is opened, or another TV picked, halfway through?
- What if the TV goes away and comes back?
- What if a second command comes before the TV has acted on the first, or from another control: keys, seek bar, media
  keys, the TV's remote?
- Does it hold for a file, a web link and a torrent? For a name with spaces, `%`, `#` or letters outside English?

## 3. Lint and the whole suite

```sh
npm run lint
```

On a Mac, `npm test` should pass. Anywhere else some tests always fail, so compare with `main`. Run this whole block in
**one** Bash call, in the background or with a 10-minute limit: each suite takes about 3 minutes in a container.

```sh
OUT=$(mktemp -d); MAIN=$OUT/main
suite() { SPRITZ_SOAP_TIMEOUT_SCALE=0.02 node --test --test-reporter=tap --test-timeout=60000 "test/**/*.test.js"; }
failed() { grep -E '^ *not ok' "$1" | sed -E 's/^ *not ok [0-9]+ - //' | sort -u; }
git fetch -q origin main && git worktree add -q --detach "$MAIN" origin/main && ln -s "$PWD/node_modules" "$MAIN/node_modules"
suite > "$OUT/mine.tap"; (cd "$MAIN" && suite > "$OUT/main.tap")
git worktree remove --force "$MAIN"
grep -HE '^# (tests|pass|fail|skipped) ' "$OUT/mine.tap" "$OUT/main.tap"
echo "--- failures that are only yours:"; comm -13 <(failed "$OUT/main.tap") <(failed "$OUT/mine.tap")
echo "--- fail on both, so checked nothing:"; comm -12 <(failed "$OUT/main.tap") <(failed "$OUT/mine.tap")
echo "--- skipped here:"; grep -E '^ *ok .*# SKIP' "$OUT/mine.tap" | sed -E 's/^ *ok [0-9]+ - //' | sort -u
```

- **Look at the totals first.** Both runs must end with a `# tests` line, and the numbers must be close. A run cut short
  has fewer failures and looks clean.
- **A test that fails or skips on both sides checked nothing.** In a container that is most of DLNA and film serving.
  List the ones in the area you changed as not checked here, and wait for CI's `check` job, which runs on a Mac.
- Do not run the two suites side by side: timing tests fail when the machine is busy.
- A failure that comes and goes needs several runs on both sides before you call it old. Never skip or loosen a test to
  get past it.

## 4. Look at it

- Layout or styling: `npx electron build/check-layout.js` measures overlaps and cut-off dialogs at several window
  sizes. It needs Electron's binary (`node node_modules/electron/install.js`) and a screen. In a Linux container:
  `xvfb-run -a npx electron --no-sandbox build/check-layout.js`.
- On a Mac with the addons built: `npm start`, and do the thing by hand. `SPRITZ_DEBUG=1 npm start` writes
  `/tmp/spritz-cast.log`, `/tmp/spritz-dlna.log` and `/tmp/spritz-torrent.log`.
- `native/`, `build/` or dependencies: CI's `package` job builds and checks the app. Wait for it.

## 5. What only a person can check

No test here plays a film on a TV, hears sound or sees the picture. If the change touches any of these, list it for the
person as "not tried", with the exact steps to try:

- Any route to a real TV. First make sure the TV is awake: `docs/building.md`, "Testing casting on a real TV".
- Sound, HDR, hardware decoding, picture quality.
- The TV app. `git add` any new file first, or it is left out of the package. Then `npm run package:receiver`, install
  it on the TV, **close the app there** and open it again: a running app keeps the old code. The exact commands are at
  the top of `build/package-receiver.js`.
- A long pause (over a minute), and a TV switched off mid-film.

## 6. Report

Say in this order: what was wrong and what happens now; which tests failed before and pass now; the suite against
`main`; what was not tried. Do not write "works" for anything in step 5 that nobody tried.
