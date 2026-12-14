# Hand Cricket 1–6 · Odd or Even PvP

Playable 2-player PvP **Hand Cricket** (numbers **1 to 6**, **Odd or Even** toss) built as a static web app for GitHub Pages.

Based on the classic rules from [How to Play Hand Cricket (Instructables)](https://www.instructables.com/How-to-Play-Hand-Cricket/).

## Features

- **2-Player Online PvP with Room Codes**: Create a private room to generate a 5-character room code (and shareable `?room=CODE` invite link); your opponent types the code to enter.
- **Fair Simultaneous Reveal**: Moves are locked with SHA-256 commit-reveal before both hands appear, preventing peeking.
- **Resilient Connectivity**: Combines WebRTC P2P (`PeerJS`), MQTT-over-WSS relay fallback, and same-browser `BroadcastChannel`.
- **Authentic 1–6 Rules**:
  - **Odd or Even Toss**: Caller picks Odd/Even, both throw 1–6, sum decides who chooses Bat or Bowl.
  - **Scoring & Wickets**: Different numbers add the batter's number (1–6) to the score; matching numbers = **OUT!**
  - **Configurable Wickets & Shot Clock**: Play 1 Wicket (Classic), 3, or 5 wickets, with optional 15s / 25s shot clock.
  - **Solo Practice vs CPU** included for quick warmups.

## Local Development

```bash
npm install
npm test
npm run dev
npm run build
npm run deploy   # publishes dist/ to gh-pages branch
```
