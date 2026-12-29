# CheeseSim

**Drive your robot before it's built.** CheeseSim runs your FTC team's own robot code, unchanged, on a simulated robot. It is made by **FTC Team 11997 Chopped Cheese in Space** and works with any team's code.

[Get it running](#get-it-running) · [User guide](www/guide/guide.md) · [Build and release](BUILDING.md) · [Privacy](PRIVACY.md)

![CheeseSim's main menu, with the team's robot on a wheel of cheese out in space, in front of a chopped cheese planet with rings](.github/cheesesim.webp)

## What it does

- **Runs your real OpModes.** It builds your Android Studio project and runs it against the real FTC SDK, with an emulated Control Hub, motors, servos, encoders, odometry, IMU and more.
- **Plays full matches.** Your autonomous, then your TeleOp, on the match clock, on this season's field: HIVEs that tip by weight, FLOWERs, POLLEN, NECTAR, a live scoreboard and a referee.
- **Shows your dashboards.** FTC Dashboard and Panels start with your code, beside the field, with live telemetry, graphs and settings you can change while it drives.
- **Helps you improve.** Replay in slow motion, race the ghost of your best match, read a report with a shot map, and see how steady an autonomous is.
- **Uses a controller or the keyboard,** also in the menu, and your own robot's CAD.

![A match with four robots on the BIOBUZZ field, on a moon made of cheese next to the team's corner store](.github/match.webp)

## Get it running

You need [Node.js](https://nodejs.org) (LTS), [Git](https://git-scm.com), and Android Studio with your robot project.

```bash
git clone https://github.com/FriesCoin/SolversScope.git CheeseSim
cd CheeseSim
npm install
npm run compile
npm start
```

It opens with a menu. Choose your robot project there, press **Build**, then **Play a match**.

**To update:** `git pull`, `npm run compile`, `npm start`.

**For FIRST's own field model,** press **Import field CAD…** and choose its `config.json` and `.glb` files. To have it in the installers too, copy the `lite/static/bundledAssets` folder from a teammate, or [take it from an installed SolversScope](BUILDING.md#firsts-field-model). It is FIRST's CAD, so it isn't in this repository. Without it CheeseSim draws the field itself.

## More

- [User guide](www/guide/guide.md): also in the app, under **Help → How to Use CheeseSim** or **F1**
- [`BUILDING.md`](BUILDING.md): the field model, tests and installers
- [`CLAUDE.md`](CLAUDE.md): how the code is laid out, for developers
- [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`PRIVACY.md`](PRIVACY.md)

CheeseSim was called CheeseScope until December 2026. An older version did more: log graphs, Shot Lab, a driving game with online matches, and Ask. It is in the history at commit [`27cd264`](https://github.com/FriesCoin/SolversScope/tree/27cd264).

## Credits and license

CheeseSim is a modified version of [SolversScope](https://github.com/FTC-23511/SolversScope) by FTC Team 23511 Seattle Solvers, which is built on [AdvantageScope](https://github.com/Mechanical-Advantage/AdvantageScope) by Littleton Robotics. Thank you to both teams. Their copyright notices and [license](LICENSE) stay with the code.
