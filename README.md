# CheeseScope

**See what your robot actually did.** CheeseScope is the desktop app **FTC Team 11997 Chopped Cheese in Space** uses to replay robot logs, graph live data and practice driving in simulation. It works for any FTC or FRC team.

[Get it running](#get-it-running) · [User guide](www/guide/guide.md) · [All features](CAPABILITIES.md) · [Build and release](BUILDING.md)

## What it does

- **Review a match:** open WPILOG, Hoot, REVLOG, Road Runner, CSV, NI DS or RLOG files, with graphs, 2D and 3D fields, synced video and log statistics.
- **Watch it live:** stream over NT4, Phoenix, RLOG or FTC Dashboard.
- **Practice without a robot:** Drive Sim runs your own TeleOp code on a simulated robot. Drive Competition is a driving game with bots and online matches (**WASD** move, **← →** turn, **Space** shoot, **Shift** or **X** intake).
- **Ask questions:** an AI model on your computer answers questions about the open log or FTC rules, with no internet needed.
- **Dig deeper:** Shot Lab, Auto Check, Telemetry reports, Multisim run comparison, Camera POV and export to CSV or WPILOG.

## Get it running

There are no CheeseScope installers yet, so run it from source. You need [Node.js](https://nodejs.org) (LTS) and [Git](https://git-scm.com).

```bash
git clone https://github.com/FriesCoin/SolversScope.git CheeseScope
cd CheeseScope
npm install
npm run compile
npm start
```

**Add the fields and HIVEs once.** They are FIRST's CAD, so they are not in this repository. Copy the `lite/static/bundledAssets` folder from a teammate, or [take it from an installed SolversScope](BUILDING.md#the-fields-and-hives).

**To update:** `git pull`, `npm run compile`, `npm start`.

**Coming from SolversScope?** The first time CheeseScope opens, it brings over your settings, tabs, added robots and leaderboard account. SolversScope keeps its own copy.

You do not need a robot. Open a log file, or drive in Drive Competition. A few features need more:

- **Drive Competition multiplayer and the leaderboard:** an internet connection.
- **Drive Sim (your own TeleOp code):** your robot-code project and Android Studio on that computer. A controller is optional: without one, the keyboard drives (WASD, arrows to turn).
- **Multisim and running autos from the app:** the robot-code repository checked out on that computer.
- **Ask:** a 3.3 GB model file, and 8 GB of memory or more ([how to add it](BUILDING.md#run-from-source)).

## Documentation

- [`CAPABILITIES.md`](CAPABILITIES.md): a plain list of everything CheeseScope can do
- [`www/guide/guide.md`](www/guide/guide.md): the user guide for new members (in the app: **Help, How to Use CheeseScope**, or **F1**)
- [`setup.md`](setup.md): add your robot's CAD, run your code's sim, fix common problems
- [`MCP_CINEMATIC_SHOTS.md`](MCP_CINEMATIC_SHOTS.md) and [`tools/cheesescope-mcp/README.md`](tools/cheesescope-mcp/README.md): render cinematic clips of replays with the CheeseScope MCP server
- [`PRIVACY.md`](PRIVACY.md): what is (and isn't) sent online
- [`BUILDING.md`](BUILDING.md): run from source, build installers and publish updates
- [`CONTRIBUTING.md`](CONTRIBUTING.md): how to contribute
- [`CLAUDE.md`](CLAUDE.md): developer guide to the code layout and conventions

## Credits and license

CheeseScope is a modified version of [SolversScope](https://github.com/FTC-23511/SolversScope) by FTC Team 23511 Seattle Solvers, which is built on [AdvantageScope](https://github.com/Mechanical-Advantage/AdvantageScope) by Littleton Robotics. Thank you to both teams. Their copyright notices and [license](LICENSE) stay with the code.
