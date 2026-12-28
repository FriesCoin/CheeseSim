# Contributing to CheeseScope

Thank you for your interest in contributing to **CheeseScope**! This project is developed for **FTC Team 11997 Chopped Cheese in Space**, on top of SolversScope by FTC Team 23511 Seattle Solvers. To ensure that CheeseScope remains reliable for all team members and simulations, we have established a set of guidelines for contributions.

Please remember to behave with **Gracious Professionalism** in all interactions.

## General Contribution Rules

- **Reliability is Paramount:** CheeseScope is a critical diagnostic and simulation tool. Changes must not break existing visualization capabilities or log parsing.
- **Backward Compatibility:** Changes should support existing log formats and configurations where possible.
- **Platform Parity:** CheeseScope runs as a desktop application on Windows and macOS.
- **Documentation:** Most code changes require corresponding updates.

## Development Setup

CheeseScope is a Node.js application using Electron and TypeScript, featuring a 6-DoF physics engine and the Drive Competition driving game (WASD to move, arrow keys to turn), and a Drive Sim that runs your own TeleOp code.

1. **Node.js Version:** Ensure you have Node.js installed (LTS version recommended).
2. **Clone the Repository:**
```bash
git clone https://github.com/FriesCoin/SolversScope.git CheeseScope
cd CheeseScope
```
3. **Install Dependencies & Start:**
```bash
npm install
npm run ask:engine
npm run compile
npm start
```
