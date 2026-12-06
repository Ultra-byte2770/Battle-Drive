# Working on Battle Drive

This repository is the game's source and the archive of its development chat. Keep both up to
date with every change.

- **Build and test:**
  - `npm install` (TypeScript only), then `npm run build` and `npm test`.
  - The UI check: `python3 tools/ui-smoke.py "file://$PWD/dist/battle-drive-vX.Y.Z.html"`.
- **For every new version:**
  1. Bump `version` in `package.json` and in the "Version" line of `README.md`.
  2. Add a `CHANGELOG.md` entry.
  3. In `docs/HISTORY.md`, add the user's request word for word, plus any decisions that filled
     gaps, and a row in the timeline.
  4. Copy new uploads to `docs/uploads/`, list them in `docs/uploads/README.md`, and add any
     screenshots shown to `docs/screenshots/`.
  5. Put the built single-file game, `dist/battle-drive-vX.Y.Z.html`, in `releases/`.
  6. Commit as `vX.Y.Z: <changelog title>` and push `main`.
  7. Add the commit to the "Version commits" table in `docs/HISTORY.md` and to
     `tools/tag-versions.sh`. Tags can't be pushed from the chat workspace, so this table is the
     record.
- **Standing rules:**
  - The AI obeys the same rules as the player.
  - Ignore weapons and systems shown on car cards unless the user defines them.
  - No two named rivals drive the same car.
