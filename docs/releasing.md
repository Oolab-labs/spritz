# Releasing Spritz

For maintainers. Build and package the app first, as in [Building Spritz](building.md).

## Releasing a signed build (maintainers)

`npm run dist` alone produces an **ad-hoc-signed** `.dmg` — it runs, but users hit the
Gatekeeper prompt (see [Install](../README.md#install)). A friction-free release needs an Apple
Developer account ($99/yr):

1. Install your **Developer ID Application** certificate in the login keychain.
2. In `package.json` → `build.mac`, replace `"identity": "-"` (which forces ad-hoc signing) with
   your certificate's name, e.g. `"identity": "Your Name (TEAMID)"`, and add `"notarize": true`.
3. Export credentials and build:
   ```sh
   export APPLE_ID="you@example.com"
   export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"   # appleid.apple.com → App-Specific Passwords
   export APPLE_TEAM_ID="<TEAMID>"
   npm run dist
   ```
4. Publish to a GitHub pre-release (don't commit the artifacts to the repo). Tag the commit
   the app was built from, and attach the five files every release carries: the `.dmg`, the
   `.zip`, the receiver `.ipk`, the corresponding-source tar (see
   [GPL binaries and corresponding source](#gpl-binaries-and-corresponding-source)) and
   `SHA256SUMS`; use `RELEASE-NOTES-v<version>.md` as the notes:
   ```sh
   V=2.0.0-rc.23
   gh release create v$V --target <build-commit> --prerelease --title "Spritz $V" \
     --notes-file RELEASE-NOTES-v$V.md \
     dist/Spritz-$V-arm64.dmg dist/Spritz-$V-arm64-mac.zip \
     dist-receiver/com.spritz.receiver_<receiver-version>_all.ipk \
     Spritz-$V-corresponding-source.tar SHA256SUMS
   ```
   No script makes the last two files. **The corresponding-source tar** is a folder named
   `Spritz-<version>-corresponding-source/` holding `archives/` (the upstream source release of
   every GPL and LGPL component at the bundled version), `formulae/` (the Homebrew recipe each
   was built from), a `README.md` index and a `SHA256SUMS`, packed with `tar -cf`. If every
   bundled binary is byte-identical to the previous release's (compare them ignoring code
   signatures), reuse the previous tar under the new name and say so in its index.
   **`SHA256SUMS`** is `shasum -a 256` over the other four files, run in the folder that holds them.

   **A release with a Windows version** carries two more files, both taken from the `windows-package` and
   `windows-source` jobs of the CI run on the release commit, not built by hand:
   `Spritz-<version>-windows-x64-setup.exe` and `Spritz-<version>-windows-corresponding-source.tar`. `SHA256SUMS` then
   covers six files. Check that each file's checksum equals the one GitHub shows for the job's output.

   The website needs no change: its download buttons and [download page](https://oolab-labs.github.io/spritz/download/) find
   the newest published release by the names of its files (`site/assets/releases.js`), so keep the names as they are.

   Only the current version's notes file stays in the repo. Once `gh release view v<previous>
   --json body` shows the previous release's notes are published, delete its
   `RELEASE-NOTES-v<previous>.md`; the release page keeps the history.

## GPL binaries and corresponding source

Each release attaches **`Spritz-<version>-corresponding-source.tar`**: the source archives of the GPL and LGPL components at the exact versions inside that release, the Homebrew build recipe for each library, an index (`README.md` inside it) and checksums. You do not need to ask for it. If something is missing, open an issue and it will be provided at no charge.

Spritz combines and (in packaged builds) distributes GPL-licensed media components —
**FFmpeg** built with the GPL encoders x264/x265, and **libmpv** linked against
`libass` and the GPL `librubberband`. The tar attached to each release is the complete corresponding source; the projects
themselves live here:

- FFmpeg 8.1.1 — https://git.ffmpeg.org/ffmpeg.git (tag `n8.1.1`)
  - x264 — https://code.videolan.org/videolan/x264
  - x265 — https://bitbucket.org/multicoreware/x265_git/src/master/
- mpv / libmpv 0.41.0 — https://github.com/mpv-player/mpv (Homebrew `mpv` formula)

This repository is source-only: those binaries and the compiled `*.node` addons are
not committed. Build them as described under [Build & run from source](building.md#build--run-from-source). If you redistribute a
compiled build of Spritz (e.g. a `.dmg`) that contains these binaries, you must
accompany it with the same offer of corresponding source.
