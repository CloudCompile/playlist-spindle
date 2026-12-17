# Playlist (Spindle extension)

A curated queue of the characters you are actively playing, for Lumiverse.

The home screen's "recent chats" list grows into a swamp once you have a few
hundred cards, so picking a story back up turns into a hunt. This extension
keeps a short, hand-ordered rotation instead:

- **Next up** picks whichever card you have left alone longest (and anything
  you have not started yet) and opens its latest chat in one click.
- Each row shows the card's nickname and title, when you last chatted, and how
  many chats it has.
- Reorder with arrows, archive with ✓ when a story is done, remove with ×.
- Add with search; the queue is stored per user on the server, so every device
  and browser sees the same rotation.

## Permissions

- `chats` — find each card's latest chat so "Resume" opens the right one.
- `characters` — read names, nicknames and avatars for the queue.

Grant both in Extensions → Playlist → Permissions. The tab explains what is
missing if either is not granted.

## Layout

```
spindle.json      manifest
dist/backend.js   queue storage + chat/character lookups
dist/frontend.js  drawer tab UI
```

`dist/` is committed, so the host installs the built files directly without a
build step.

## Dev harness

`dev/harness.mjs` loads `dist/backend.js` and `dist/frontend.js` into jsdom with a
stub `ctx`/`spindle`, wiring them to a live instance so the queue, search, resume
targets and archive all run against real characters and chats:

```bash
bun add -d jsdom
LUMI_TOKEN=<watcher token> node dev/harness.mjs
```
