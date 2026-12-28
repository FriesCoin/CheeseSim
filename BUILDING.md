# Building and releasing SolversScope

## Run from source

Needs **Node.js** (LTS) and **Git**.

```bash
npm install          # also copies the committed assets into lite/static/bundledAssets
npm run ask:engine   # the libraries the Ask tab runs its model with
npm run compile      # builds the app (Rolldown)
npm start            # opens SolversScope in development mode
```

From source, the Ask tab asks for its model once: press **Choose the model file…** and pick `gemma-4-e2b.gguf`, or
either `SolversScope-Windows-model` file with the other one in the same folder. For general facts it also uses the offline Wikipedia
in `askWikipedia/wikipedia.db`, which is not in git (see "Build the installers"). Ask works without it, but gets more facts wrong.

The official FTC field, the tipping-HIVE sim field and the HIVE models are FIRST CAD. They are **not in git**: keep
them in `lite/static/bundledAssets/` (gitignored). `npm start` and the installers both read that folder.

## Build the installers

Build on a computer where `lite/static/bundledAssets/` is full. The build stops with a list of anything missing
(`tools/checkShippedAssets.cjs`), so an installer can never ship without its fields.

```bash
npx electron-builder build --mac dmg --arm64      # Mac DMG (Apple Silicon); signed ad hoc so it launches
npx electron-builder build --win nsis --x64       # Windows installer; on a Mac this needs Rosetta
```

The Windows installer also needs Microsoft's C++ runtime in `askEngine/win-x64-runtime/` (`msvcp140.dll`, `vcruntime140.dll`,
`vcruntime140_1.dll` from Visual Studio's `VC\Redist` folder; the **Windows checks** action on GitHub saves them as a download).

Both need Ask's offline Wikipedia, `askWikipedia/wikipedia.db` (not in git: copy it from a teammate, or build it). To build it,
download the newest `wikipedia_en_top_nopic` file from https://download.kiwix.org/zim/wikipedia/ (about 3 GB) and run
`npm run ask:wikipedia -- <that file>`. You can delete the download afterwards.

The Mac build also needs the model at `askModel/gemma-4-e2b.gguf` (copy it from SolversScope's data folder). Publish the DMG in
pieces (`hdiutil segment -segmentSize 1900m -o SolversScope-Mac <the dmg>`) and the model for Windows as
`split -b 1900m` pieces named `SolversScope-Windows-model.part1` / `.part2`.

Before publishing, upload the files to a draft release and run the **Installer check** action with the release's id. It installs
SolversScope on a Windows machine, opens every tab and asks Ask two questions. To also check that it updates itself, add both files of a test update
(`UPDATE_VERSION=<higher version> npm run update:pack`) to the draft, and delete them again before publishing.

## Automatic updates

Installed copies (Mac and Windows) update their own code. SolversScope looks for a newer version when it opens and every
hour, downloads it in the background (a few MB), and runs it the next time it opens. Users can't turn this off; all they
see is "SolversScope was updated to version …". If a version can't start on a computer, that computer goes back to the last one
that worked. This started with 1.3.0: anyone on 1.2.3 or older has to install once more by hand.

To send an update to everyone:

1. Raise `version` in `package.json`.
2. `npm run update:pack` compiles and signs the update into `dist/update/`.
3. Try it first, then run `npm run update:publish`. It reaches every open app within the hour, and there is no "undo": to
   fix a bad update, publish a higher version.

An update carries only `bundles/`, `www/` and `simRuntime/`. A new Electron or `node_modules` version, robot or field model, or Ask
engine or process needs new installers. `update:pack` notices and stops; then run `npm run update:base` and `npm run compile`, and
build and publish the installers **before** packing and publishing the update. Users of older installers then get a button that
opens the Releases page. Publish the update after every installer release too, so people who already have SolversScope get it.

Updates go on the `updates` pre-release on GitHub. Don't delete it or mark it as the latest release.

**The signing key** is `~/.config/solversscope/update-key.pem` on the release computer. Apps refuse any update it didn't sign.
Keep a private backup (a password manager, for example) and never put it in git or share it: whoever has it can run code on every
user's computer, and if it is lost, nobody can be updated without installing again.

`npm run test:update` checks the signing, unpacking and going-back rules.

---

Installers are written to `dist/`. Do not publish them publicly: they contain FIRST's field CAD.

If a locally built Mac copy says it "quit unexpectedly", run:

```bash
codesign --force --deep --sign - /Applications/SolversScope.app && xattr -cr /Applications/SolversScope.app
```
