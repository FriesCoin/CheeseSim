# Building CheeseScope

## Run from source

```bash
npm install
npm run compile      # half a second; npm run watch does it on every save
npm start
npm test             # type check, physics, field, scoreboard, CAD splitting
```

`npm run test:robotsim -- <robot project> [OpMode]` builds a real robot project and runs one of its OpModes without the app.

No Android Studio on this computer? `test/standin/` is a stand-in robot that needs no Java:

```bash
mkdir -p /tmp/home && cp -r test/standin/project /tmp/home/
HOME=/tmp/home JAVA_HOME=$PWD/test/standin/jdk npm start
```

## FIRST's field model

The field, its tipping HIVEs and the sign on them are FIRST's CAD and artwork. They may not be redistributed, so they are **not in git**. Keep them in `lite/static/bundledAssets/` (gitignored). Without them CheeseScope draws the field itself.

Copy that folder from a teammate, or take it from an installed SolversScope, the app CheeseScope is based on. On a Mac:

```bash
npx @electron/asar extract /Applications/SolversScope.app/Contents/Resources/app.asar /tmp/solversscope-app
mkdir -p lite/static
cp -R /tmp/solversscope-app/lite/static/bundledAssets lite/static/
cp /tmp/solversscope-app/www/textures/biobuzz-sign.webp www/textures/
```

On Windows the first file is `%LOCALAPPDATA%\Programs\solversscope\resources\app.asar`.

Only these folders in it are used: `Field3d_BioBuzzSim` (the field whose HIVEs can tip), `Field3d_20262027FTCFieldV1`, `Robot_BioBuzzHiveRed` and `Robot_BioBuzzHiveBlue`.

## Installers

Build on a computer that has the models above; the build stops with a list of anything missing.

```bash
npm run build -- --mac dmg --arm64     # Apple Silicon; signed ad hoc so that it launches
npm run build -- --win nsis --x64      # on a Mac this needs Rosetta
```

They are written to `dist/`. **Don't publish them:** they contain FIRST's field CAD. Never put them in git either.

If a Mac says a copy you built "quit unexpectedly":

```bash
codesign --force --deep --sign - /Applications/CheeseScope.app && xattr -cr /Applications/CheeseScope.app
```
