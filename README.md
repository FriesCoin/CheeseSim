# SolversScope

**See what your robot actually did.** SolversScope is a desktop app for FTC and FRC teams to replay robot logs, graph live data and practice driving in simulation. It is built by **FTC Team 23511 Seattle Solvers** on top of [AdvantageScope](https://github.com/Mechanical-Advantage/AdvantageScope) by Littleton Robotics.

**[Download for Mac or Windows](#install-nothing-else-to-set-up)** · [User guide](www/guide/guide.md) · [All features](CAPABILITIES.md) · [Build from source](BUILDING.md)

## What it does

- **Review a match:** open WPILOG, Hoot, REVLOG, Road Runner, CSV, NI DS or RLOG files, with graphs, 2D and 3D fields, synced video and log statistics.
- **Watch it live:** stream over NT4, Phoenix, RLOG or FTC Dashboard.
- **Practice without a robot:** Drive Sim runs your own TeleOp code on a simulated robot. Drive Competition is a driving game with bots and online matches (**WASD** move, **← →** turn, **Space** shoot, **Shift** or **X** intake).
- **Ask questions:** an AI model on your computer answers questions about the open log or FTC rules, with no internet needed.
- **Dig deeper:** Shot Lab, Auto Check, Telemetry reports, Multisim run comparison, Camera POV and export to CSV or WPILOG.

## Install (nothing else to set up)

Every field, robot model, layout and texture is inside the installer. Open it and go.

| Computer | File | First launch |
| -------- | ---- | ------------ |
| **Mac** (Apple Silicon: M1 or newer, macOS 13 or newer; not Intel Macs) | [**SolversScope-Mac.dmg**](https://github.com/FTC-23511/SolversScope/releases/latest/download/SolversScope-Mac.dmg) and [**SolversScope-Mac.002.dmgpart**](https://github.com/FTC-23511/SolversScope/releases/latest/download/SolversScope-Mac.002.dmgpart) | Put both in the same folder, open the `.dmg` and drag SolversScope to **Applications**. The first time, macOS blocks it because it is not notarized: double-click it and close the warning, then go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**. |
| **Windows** (64-bit) | [**SolversScope-Windows.exe**](https://github.com/FTC-23511/SolversScope/releases/latest/download/SolversScope-Windows.exe), [**model part 1**](https://github.com/FTC-23511/SolversScope/releases/latest/download/SolversScope-Windows-model.part1) and [**model part 2**](https://github.com/FTC-23511/SolversScope/releases/latest/download/SolversScope-Windows-model.part2) | Put all three in the same folder and run the `.exe`. If SmartScreen warns, click **More info**, then **Run anyway** (it is not code-signed). It installs for your user only; no admin rights needed. |

The extra files carry the 3.3 GB model for the **Ask** tab (GitHub limits each file to 2 GB). After installing you can delete the downloads. Ask needs 8 GB of memory or more.

You do not need a robot. Open a log file, or drive in Drive Competition.

The installer includes the Seattle Solvers robot CAD. To use a different robot, choose **File → Import Robot CAD…** (see [`setup.md`](setup.md), part 3).

All downloads, with release notes, are on the [Releases page](https://github.com/FTC-23511/SolversScope/releases). After you install it, SolversScope [updates itself](BUILDING.md#automatic-updates). For **Linux**, Vihaan ported SolversScope: get [the v1.1.0 AppImage](https://github.com/FTC-23511/SolversScope/releases/download/v1.1.0/SolversScope-Linux.AppImage) (it is older than the current Mac and Windows installers).

Needs more than the install:
- **Drive Competition multiplayer and the leaderboard:** an internet connection.
- **Drive Sim (your own TeleOp code):** your robot-code project and Android Studio on that computer. A controller is optional: without one, the keyboard drives (WASD, arrows to turn).
- **Multisim and running autos from the app:** the team's robot-code repository checked out on that computer.

---

## Documentation

- [`CAPABILITIES.md`](CAPABILITIES.md): a plain list of everything SolversScope can do
- [`www/guide/guide.md`](www/guide/guide.md): the user guide for new members (in the app: **Help, How to Use SolversScope**, or **F1**)
- [`setup.md`](setup.md): add your robot's CAD, run your code's sim, fix common problems
- [`MCP_CINEMATIC_SHOTS.md`](MCP_CINEMATIC_SHOTS.md) and [`tools/solverscope-mcp/README.md`](tools/solverscope-mcp/README.md): render cinematic clips of replays with the SolversScope MCP server
- [`PRIVACY.md`](PRIVACY.md): what is (and isn't) sent online
- [`BUILDING.md`](BUILDING.md): run from source, build installers and publish updates
- [`CONTRIBUTING.md`](CONTRIBUTING.md): how to contribute
- [`CLAUDE.md`](CLAUDE.md): developer guide to the code layout and conventions

For questions, feedback, or support, contact FTC Team 23511 Seattle Solvers at **software@seattlesolvers.com**.
