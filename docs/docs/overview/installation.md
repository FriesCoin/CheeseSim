---
sidebar_position: 1
---

# 📦 Installation

There are no CheeseScope installers yet, so run it from source. You need [Node.js](https://nodejs.org) (LTS) and [Git](https://git-scm.com).

```bash
git clone https://github.com/FriesCoin/SolversScope.git CheeseScope
cd CheeseScope
npm install
npm run compile
npm start
```

## The fields and HIVEs

The official FTC field and the sim field are FIRST CAD and are not in the repository. Copy the `lite/static/bundledAssets` folder from a teammate before running, or take it from an installed SolversScope: `BUILDING.md` in the project shows how.

## Updates

Run `git pull`, then `npm run compile`, then `npm start`. Your settings and any robots you added are kept.

## Coming from SolversScope

The first time CheeseScope opens, it brings over your settings, tabs, added robots and leaderboard account. SolversScope keeps its own copy, so you can keep using both.

## Your robot

CheeseScope comes with Seattle Solvers' robot CAD as an example. To use your own, add its `.glb` with **File → Import Robot CAD…**; the setup guide (`setup.md`) walks through exporting it.
