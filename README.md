# World of Planes

A flight simulator of Malaysia that runs in the browser, on phones (landscape) and computers.

**Play:** https://behjianyuan.github.io/WorldOfPlanes/

- Start at a real gate, push back, taxi, take off, fly and land. Flights take as long as they do in real life; the 1× button speeds them up if you like.
- Runways, taxiways, aprons, stands and buildings come from OpenStreetMap. Terrain and imagery are real too.
- Fourteen airliners, with the Primary Flight Display and Navigation Display always on screen.
- **Take off** does the whole flight for you, from rotation to landing. To fly it yourself, raise the thrust with THR and pull the stick back at rotation speed instead.
- The **1×** button speeds time up to 2×, 5×, 8× or 10×, all the way to the gate.
- Choose the runway, and which end of it, for take-off and landing, or leave both on automatic.
- **Skip to landing** jumps to 10,000 ft on the way down to your destination.
- **Autopilot** flies you to any airport, from the gate or in mid-air, and warns you when the runway is too short for your plane.
- **Restart** takes you back 20 seconds at any time. Nothing ever crashes: landmarks, hills and buildings act like walls, and running off into the sea ends with a splash.

## Controls

Touch: stick to fly and steer (pull down to climb), slide THR for thrust, drag the scene to look around, tap the navigation display to change its range.

| Key | Action |
| --- | --- |
| Arrow keys or WASD | Fly and steer |
| Page Up / Page Down | Thrust |
| G, F, R | Gear, flaps down, flaps up |
| B, K, X | Brakes, spoilers, reverse thrust |
| V, T | Change view, speed up time |
| P | Autopilot |
| Backspace | Restart, back 20 seconds |

## Run it locally

There is no build step. `node tools/serve.mjs` then open http://localhost:5230.

`node tests/fly.mjs KUL PEN B738` flies a whole flight without graphics and prints the result.

Sources and licences are in [CREDITS.md](CREDITS.md). This is a fan-made game, not affiliated with any airline, airport or manufacturer, and not for real navigation.
