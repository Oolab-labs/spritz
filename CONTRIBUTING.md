# Contributing

Bug reports, fixes and TV test results are all welcome.

**A report about your TV is one of the most useful things you can send.** Spritz has been tested on one LG TV. Say which model
you have, which rows appeared in the cast menu, and what worked. [Troubleshooting](docs/troubleshooting.md#report-a-problem) says
what to put in a bug report. Report security problems [privately](SECURITY.md).

## Changing the code

1. [Build Spritz](docs/building.md). To lint and run the tests you need only `npm ci --ignore-scripts` and
   `npm rebuild node-datachannel`.
2. Make the change on a branch, with a test that fails without it.
3. Run `npm run lint` and `npm test`.
4. Open a pull request. Say what changes for the person using Spritz, and what you tried on a real TV and what you did not.

[`CLAUDE.md`](CLAUDE.md) is a one-page map of the code and of what catches people out. It is written for coding agents and is
just as useful to people.

Please keep films, `bin/` and built addons out of git. For anything large, open an issue first.

## What will not be accepted

Search, catalogs, built-in sources, or anything that gets around copy protection. See
[Acceptable use](README.md#acceptable-use).

By contributing, you agree that your work is licensed under GPL-3.0-or-later, like the rest of Spritz.
