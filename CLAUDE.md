# CLAUDE.md: developer guide

**CheeseSim** (called CheeseScope until December 29, 2026) is the app of **FTC Team 11997 Chopped Cheese in Space**. It does one thing: it runs a team's own robot code on a
simulated robot, on this season's field (BIOBUZZ, 2026-27). It is a modified SolversScope (FTC 23511 Seattle Solvers), which is built on
AdvantageScope (Littleton Robotics). **Keep both credits** (README, About box, `LICENSE`, file headers): the license requires them.
The old, much larger app is in the history at `27cd264`.

## Commands

```bash
npm install
npm run compile        # Rolldown, half a second
npm start
npm test               # type check + test:sim + test:extras + test:match + test:cad
npm run test:robotsim -- <robot project> [OpMode]   # real code, no app
npm run dress:robot -- <export folder>   # the team's CAD export -> bundledAssets, with its looks
npm run paint:world    # paints the planet, the hills and the sky again (`-- planet --preview` = a quick look at one)
npm run format
```

- `test:robotsim` reads `TEST_PADS` (`[[s,{index:value}],...]`), `TEST_SECONDS`, `TEST_INIT`, `TEST_EVERY`, `TEST_SETUP` (a saved setup), `SIM_CACHE`, `V=1`.
- Without Android Studio: `test/standin/` is a robot without Java (`HOME=<folder with a copy of its project> JAVA_HOME=$PWD/test/standin/jdk npm start`).
- Dev runs share your real settings folder: pass `--user-data-dir=<folder>` when testing (`npx electron bundles/main.js --user-data-dir=/tmp/x`).

## Rules without exceptions

1. **No built-in controls or robot behaviors.** The robot does only what the team's code maps. CheeseSim is the world, not the robot.
2. **Never commit FIRST's CAD, artwork or manual** (`lite/static/bundledAssets`, `www/textures/biobuzz-sign.webp`: gitignored), installers, keys or tokens.
   Rules from the manual are written in our own words.
3. **Never guess a motor or servo model** from a configuration file: it only names the brand. An imported one doesn't turn until its model is picked.
4. **Every number measured on the real robot or a real ball lives in `RobotConstants.ts`,** with where it comes from. Don't hard-code one elsewhere.
5. **The app contacts nothing.** No updates, no counting, no spell-check downloads. The dashboards answer this computer only.
6. Keep the notices in `licenses/` for what is still used (Horizon FTC 36596: `HubVelocityLoop.ts`).

## How it fits together

```
window (src/hub, www)  <- WindowMessages ->  main process (src/main/electron)  <->  utility process (src/main/robotSim)  <- JSON lines ->  Java (simRuntime)
page, 3D field, sound                        files, dialogs, menus                  physics every 0.25 ms, Gradle, clock                      the team's code on the real FTC SDK
```

- **`src/main/robotSim/RobotSimHost.ts`** (no Electron) builds the project with its own Gradle wrapper plus `simRuntime/cheesesim.init.gradle`,
  compiles `simRuntime/java` against that project's SDK (kept until either changes), starts it and steps the robot in real time.
  `buildCache.ts` skips Gradle when no file of the project changed.
- **`simRuntime/java`** plays the Robot Controller app: hubs are emulated at `LynxUsbDevice`, I2C chips at register level. `SimClassLoader` changes
  classes as they load: android.jar's methods do nothing or run their version in `shims/`, and so do a few of the SDK's. `Runner` is the app's event
  loop, `SimOpModeHost` its OpMode manager. Lines on stdin/stdout: in `s` (sensors), `pad`, `init`, `start`, `stop`; out `hello`, `ready`, `out`
  (motors, servos), `state`, `tel`, `log`, `dash`, `fatal`. Closing stdin ends it. Windows only ends a wait 64 times a second, which made robot code eight times too slow:
  `WireClock` makes up for it, and wakes this app's own clock (`k`).
- **Dashboards** (`Dashboards.java`, `src/hub/Dashboards.ts`): FTC Dashboard and Panels really run. We call the methods they marked for the
  Robot Controller app (`@OnCreate`, `@OnCreateEventLoop`, `@WebHandlerRegistrar`, `@OpModeRegistrar`; `ClassScan` finds them), serve pages that
  register with the SDK's web server, and show each one in an iframe. `Fakes.apk()` is a dex file holding only class names, because Panels reads
  those from the file. INIT/START/STOP from a dashboard come in through the `OpModeManagerImpl` shim. NanoHTTPD is bound to 127.0.0.1. Their Limelight
  links are off (ours owns 5807), and Sinister (which newer Panels uses) isn't started:
  `Scanners.java` does the one thing libraries need from it, showing them every class (Panels' `@Configurable`s). If FTC Dashboard can't start, the code is started again
  with its calls doing nothing (exit code 5, `NO_DASHBOARD`). A Panels plugin that can't start is left out, the rest goes on (`guard`).
  Loose files next to a library's classes (Panels' field pictures) come from Gradle as `RES`. Tried with FTC Dashboard 0.4.17, 0.5 and 0.6 and Panels 1.0.x before and after Sinister.
- **`src/shared/physics/robotsim/`**: `RobotSetup` (the Hardware page's data, configuration XML, `setupProblems`), `RobotSim` (the physics),
  `setupQuestions` + `wheelNames` (from a team's configuration to its own robot), `MotorCatalog`, `TeamRobot` (the default robot), `messages.ts`, then what watches a run: `RunScore`, `MatchRunner`, `Referee`, `HumanPlayer`,
  `RunStats`, `RunRecorder`, `MatchCues`, `BallCues`, `RepeatTest`. `BurstLog` says in the log how evenly a burst came out and what a late ball waited for. `SmoothView` is what is drawn: a moment between two reports, so the robot moves evenly on any screen. `Bots` + `botPaths` are the other robots: ours, not the team's code, so rule 1 isn't about
  them. They share the field's balls with the robot (`TeleopWorld`) and are drawn by `BotManager` (their three builds: `workers/botDesigns.ts`). `ShotFinder` is Find shots.
  `spots` turns marked places into Java poses. `TagVision` is what a Limelight sees: it works out where the HIVEs' tags are in the picture (none is drawn),
  and `RobotSimHost` hands the answer to `LimelightServer.java` as `ll`. It serves ports 5800 (`LimelightStream`), 5801 and 5807; `LimelightPipelines` applies each pipeline's settings. Its numbers are in `EMULATOR.limelight`.
  `TeamEvent` is an event to play (`src/hub/eventPanel.ts`): your matches are on the field, the others' results are drawn from `ADDS`. If you change the
  bots' skills, measure `ADDS` again.
- **`src/shared/physics/`**: `PhysicsEngine` (a ball in flight), `TeleopWorld` + `PiecePhysics` (HIVEs, FLOWERs, loose balls), `GamePresets` (the season's
  field), `FieldScore` (points), `FieldSolids`.
- **`src/hub/`**: `hub.ts` starts the page, `DriveSim.ts` is its logic (panel, Driver Station, project), `FieldView.ts` the 3D field with the readouts,
  `src/main/electron/fieldCad.ts` adds a person's own copy of FIRST's field; `takeOutHives` lifts the HIVEs out of it so they tip, and `DrawnHive.ts` draws them when it isn't there. `simField.ts` turns a `RobotSimView` into what is drawn, `robotHardware.ts` the Hardware page, `anglesPanel.ts` every part's angle live, `logPage.ts` the Log, `gamepads.ts` controllers and keyboard, `RunExtras.ts`
  replay, ghost, report and sound. `CodeDrawing.ts` listens to the dashboards' web sockets and draws the code's field overlay on the 3D floor. `sounds.ts` plays all there is to hear: the match clock (manual Table 9-1), a shot and
  a pickup (`BallCues`, `ballSounds.ts`). The team had every other sound taken out, so don't add any unasked. The clock's (`MatchCues`) are cut by `matchRecording.ts` out of
  `www/sounds/match.mp3`, a recording the team chose (`licenses/Match clock sound.txt`). Don't commit FIRST's own recordings. A team's own go in
  `<userData>/matchSounds` (dropped on the window). In `www/hub.html` an element with `data-el="x"` is `this.el.x` in DriveSim.
- **The main menu** (`MainMenu.ts`, `#menu` in `hub.html`, `www/menu.css`) decides nothing: its choices are copies of the panel's own controls
  (`data-like` = whose), its buttons press the panel's. The team wanted it to be another place than the sim, so the field and the moon aren't there: while it is open
  `FieldView` sends the renderer a command with a `stage` (`drawStage`), and `Field3dRendererImpl.changeScene` fades from one to the other. There your robot stands on a wheel of
  cheese (`field3d/MenuStage.ts`) in front of the planet (`World.leave`), and every page has its own place to look from (`MenuCamera.ts`).
  `www/boot/name.svg` is the name in melted cheese (letters: Bagel Fat One).
- **`src/shared/renderers/`**: `Field3dRendererImpl` (Three.js), `MatchHud` (scoreboard) and `field3d/`: the field, robots, balls and cameras.
  - **A frame:** `look/Shadows` draws the shadows, then `look/Picture` the scene with its full range of light, darkens corners,
    makes bright things glow and develops it (`look/film.ts` = the tone curve, the color grade, soft shadows and fog, patched into Three's own shaders before anything is drawn).
    Low power skips both (no shadows) and draws straight on the canvas, with the same film. So light is not limited to 1: a lamp's color is 5 or more.
  - **Models** come from workers (`workers/`) as `PackedMesh`es without materials, several times (`makeCopies`): in the levels of `levels.ts`, of which each picture shows the
    coarsest that looks the same from there, and a rough one that only casts the shadow (`layers.ts`). Only the side of a surface that its normals point to is drawn; open sheets
    get a second one (`closeUp`). `daylight.ts` works out how much light gets to each corner of a robot: that is the fourth number of its color, which `film.ts` dims the lamps and
    the sky by, and `underneath.ts` darkens the floor under it. The page gives them materials by name (`surfaces.ts`: metal, clear plastic, paint; `look/Tiles.ts`: the floor).
  - **The team robot's CAD** (`bundledAssets/Robot_HT-BIOBUZZ`) is an export dressed by `npm run dress:robot -- <folder with the export>` (`tools/robot/dress.ts`): real
    colors, the logo and the disc art (`logo.svg`, `disc.svg`, and the `.png`s made from them), the sponsors' stickers on the clear sheet at the back (`stickers.png`, where it is
    empty it is cut out), carbon fiber, dark rollers in gold wheels, the turret facing ahead, and the hood and the flywheel's big disc as parts of their own. What nobody can see from anywhere is left out (`onlySeen`). A robot's materials called `Carbon fiber` or `Metal` look like that, and pictures in a model show. Its parts and what moves them: `RobotModelParts`, `TeamRobot`.
  - **`look/lights.ts`** has every light, **`look/Pace.ts`** what is given up on a slow computer (and remembered for the next start): sharpness first, then darker corners and smooth edges. Shadows never
    go away (that looked like a glitch) and are drawn with every frame (or they lag behind), and it carefully tries again later. When nothing moves the world still draws 30 times a second, for a minute and a half.
  - **`world/`** is the moon around the field, in the field frame: `heaven.ts` = everything far away, as one shader function that the sky and the molten cheese share; it reads the pictures in `www/textures/world`, which `tools/world` paints. `Ground.ts` = the real ground (its shape and light are worked out once, on the
    graphics card), `Stones`, `Air` (steam, dust, shooting stars), `Lamps`, `Shop` (the corner store and its rover), `Pit` (what the team left there), `Marks` (boot prints, tracks, cables), `sheet.ts` = every sign and label on
    one picture, `Parts` = many things in one mesh, and `layout.ts` = what is where. Nothing in it is part of the game.
    It reacts to it, with light only: `World.hiveTipped` (`HiveManager` sees it) and `World.matchOver`.

## Conventions

- **Units:** inches, degrees, pounds and ounces in a setup; SI in the engine.
- **Frames:** field frame = origin in the center, +X toward the blue wall, +Y away from the audience. Drawing frame = FTC's traditional one,
  (x, y) → (-y, x), heading + 90° (`simToLogTranslation`). `RobotSimView` is in the drawing frame.
- **Directions:** `flip` false = the shaft turning counter-clockwise, looking at it, moves the mechanism its positive way (`MECHANISM_KINDS`). Servos: the part is at
  `atPos` when the pulse is `atUs`. A hood is flat at 0; the ball leaves at 90 - tilt, to the front
  for a positive tilt and to the back for a negative one, unless `shooter.back` swaps them (`hoodAngles.ts`, which also reads older saved robots). A CAD part turns about `cad.pivot` and is carried by `cad.on`
  (by `on` in the CAD's config while nothing is connected to it). A flywheel's or roller's part is drawn slower than it turns (`seenSpeed`).
- **Measured, so don't "fix" them:** drive motors are 312 RPM 1:1 (65.3 in/s on the real robot; the CAD notes' 12.2:1 is wrong). the ready-made robot's hood
  (tilted 12 to 29 deg) and `efficiency` 0.62 fit the code's own SHOT_MAP. HIVE: 8 POLLEN tip it, 7 don't, 3 NECTAR + 3 POLLEN do. `test:sim` checks all of these.
- **CELLs count only through their mouth,** and balls bounce off the trays (`hiveSolids`). Test shots from in front of a mouth.
- **Kept names:** the browser storage keys `solversscope.robotSimSetup` (people's robots) and `cheesescope.…` (everything else they saved). `carryOver.ts` reads the old `CheeseScope` or
  `SolversScope` settings folder once. The repository is still called SolversScope.
- TypeScript strict, Prettier with 120 columns. New files start with `Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space` and the same license lines;
  files that came from the others keep their header.

## Look

- Every color, font and shape is in `www/tokens.css` (dark is the default); canvas and WebGL code reads them through `themeColors.ts`. Buttons and fields:
  `controls.css`. Layout: `app.css`.
- Each team color has one job: **purple** (`--cs-pick`) = where you are, **green** (`--cs-go`) = what to press and what went right. Red and blue are only the
  alliances, coral (`--cs-bad`) is stop or an error.
- Rubik for text, Bagel Fat One for names and titles, M PLUS 1 Code for code and logs. Sentence case, no all-caps labels (the scoreboard and INIT/START/STOP are the exceptions).
  `tabular-nums` only on numbers.
- A `<button>` with words already looks right; add `primary` (one per view), `stop`, `quiet`, `active`, or `segmented` on a row of choices.
- Over the field it is always night: what lies on it has the class `night` (`tokens.css`), so it is dark in both themes.
- The awning hangs over the side panel and dialogs only (and over the store next to the field).
- **The scoreboard copies one the team picked** (font, capitals, colors): don't restyle it to match the app. The big number is points made and never goes
  down; the pill is points pending.
- The field stands on a small moon made of cheese at night, with a chopped cheese planet behind it and the team's corner store beside it. The field is the brightest
  place there is, and nothing stands between a camera and the field (`Lamps` hides the side you look past). No wooden deck, no flags,
  no gloss on the tiles (they are foam), no line behind a shot, and nothing that flashes, flies or pops up when a HIVE tips: the team had those taken out.
- Write for new members: plain words, and buttons that do the whole job. Change `www/guide/guide.md` when a button or a word changes.
