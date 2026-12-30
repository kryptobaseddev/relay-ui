# Relay release notes

## 1.4.0 · 2026-12-29

Cards can now show a home as it is known: read only, with gaps, and with the age of each reading. All of it is optional. An app on 1.3 needs no change, unless it sends PINs from a plain HTTP page, see below. See [LIBRARY.md](LIBRARY.md#show-what-is-known).

**New**
- `readOnly` on `HubCard`, `ConnectedCard` and in `render` of your own cards: values only, nothing to press, and no command is sent.
- A field that is missing from the state shows as "Unknown", never as 0, off or a sample value, and in a neutral colour. Totals and percentages that need it say so too. `validate` and `reduce` allow such a state only with `{ partial: true }`, and then refuse a change that depends on something unknown. A card with its own `render` opts in with `partialState: true`.
- A field that your card leaves out of its own `fields` is something the device does not have. The built-in layouts leave that row and control out, for example a lamp without a dimmer.
- `reading`: the age of the values in your own words, on every size.
- `details`: one labelled control on any card. It also works after the connection is lost.
- `fill`: the card grows to the height of its container.
- `requestId()`: request IDs on a plain HTTP home address, where browsers have no `crypto.randomUUID`. Without safe random numbers it throws and nothing is sent.

**Changed**
- On touch screens every slider, list, round button, colour dot, switch and segment reacts on at least 44 px, and no two areas overlap. On cards narrower than about 330 px the light card shows four or five colours and the free choice, instead of all six.
- PINs need a page over HTTPS or on localhost. `ConnectedCard` with `secure`, also with an access adapter of your own, and `HttpGatewayAccess` refuse before any keypad or request and say why. In 1.3 most of this failed there with a technical error, because browsers have no `crypto.randomUUID` on plain HTTP. One way did work and is now refused: calling `HttpGatewayAccess.send` yourself with a request ID of your own.
- `requestPin` and `enrollPin`, called by your own code on a plain HTTP page, still work and now write one warning to the console. Relay 2.0 will refuse them.
- Cards that leave out a field now accept changes to their other fields, and changing one field no longer changes a field the card does not have.
- With a built-in layout, `ConnectedCard` shows a snapshot with missing fields instead of an error.

## 1.3.0 · 2026-12-29

Relay now has the server part of PIN protection. See [SERVER.md](SERVER.md).

**New**
- `@kryptobaseddev/relay-ui/server`: `createPins` checks PINs, counts failures and gives grants that work once. No framework and no new dependency.
- `@kryptobaseddev/relay-ui/better-auth`: a plugin with its own tables and endpoints for `HttpGatewayAccess` and `HttpTransport`, and a client plugin for the owner's screens. Better Auth is an optional peer.
- `@kryptobaseddev/relay-ui/server/testing`: a store in memory, and `checkPinStore`, the rules that every store must keep.
- Each command is recorded before the device is called, and ends as done, failed or unknown. A request ID never runs twice.
- Wrong PINs count for each signed-in person and PIN, for the PIN as a whole, and in total. After 50 in total the PIN is switched off, and only an owner gives a new one.
- People can change their own PIN. `onEvent` lets your server alert the owner.
- A store that cannot undo a half-finished step is refused before the first PIN.
- `examples/`: a host with Better Auth, SQLite and one simulated lock, and a store in plain SQL for `node:sqlite` and better-sqlite3. The store needs a connection of its own.

**Changed**
- When a server answers a command with 504, the card says that the outcome is not known and asks to look at the device before trying again. Nothing else in the browser files changed.

## 1.2.1 · 2026-12-29

Relay is public. It is free for noncommercial use under the PolyForm Noncommercial License 1.0.0, see [LICENSE](LICENSE). The code is the same as 1.2.0.

## 1.2.0 · 2026-12-29

Relay is now a library that other apps can install. The demo works as before.

**New**
- Package `@kryptobaseddev/relay-ui` with types, one stylesheet, a React-free `contract` entry and a `testing` entry. See [LIBRARY.md](LIBRARY.md).
- `RelayRoot` keeps all styles inside Relay's own area. The host page keeps its look.
- Own cards: reuse a layout under your own id with `layout`, or draw a new one with `render`.
- `artwork` for album, poster and camera pictures. `note` for your own advice on the create-PIN screen.
- Larger touch areas on phones and tablets, and room for the notch and grab bar around the keypad.

**Fixed**
- Drives, ports, cores, volumes and samples can have any length. Before, a NAS with 2 or 12 drives was rejected and its card disconnected.
- Exact sensor readings are accepted. Before, a room at 71.34 °F was rejected.
- The thermostat, counter, number and player cards follow the units, limits and choices of their fields.
- Rules for lights, storage, cameras and jobs now follow a card that is reused under another id.
- Rendering on a server no longer fails, and sample pictures and the demo PIN store stay out of the package.
- The PIN address may be HTTP only on localhost.
- Closing the keypad while a PIN is being checked always cancels the action. Before, repeated Escape could hide the keypad and still unlock the door.
- A lock confirmation cannot change its meaning when the door changes while it is open.
- Settings a device reports between two steps no longer disconnect the card.
- Sliders on your own cards send one value after the last movement.
- Keyboard focus returns to the control after the keypad closes. Doors and requests have their own spoken names.
- Touch areas on the camera card no longer overlap, and long lists fit their charts.

**Changed**
- All style tokens start with `--relay-`. If you copied the 1.1 styles and set tokens such as `--card`, rename them.

## 1.1.0 · 2026-12-29

- Added a shared, responsive PIN keypad with two-entry setup, 4, 6 and 8-digit codes, keyboard controls, shake feedback, reduced motion and timed retries.
- Added an owner, multiple members, profile administration and an activity history with per-user filtering. The standalone demo starts a fresh session on reload.
- Added an access switch to all 42 card types. Door lock and alarm protection starts on. Protected sensor and camera views expire after 60 seconds.
- Routed protected gallery actions, inspector commands, simulator edits and resets through the shared access checks.
- Added the optional `secure` and `access` props to the React connection wrapper, plus a client adapter for single-use HTTPS grants. Real devices require an authenticated server.
- Extended the version 1 catalog with access metadata, documented security on each guide page and added the illustrated walkthrough on pages 45–48.
- Added local Git history, automated checks, a manual GitHub Pages workflow, release instructions and reproducible guide sources.

Existing connected components keep their previous behavior when `secure` is omitted. To adopt the new flow, configure an access adapter and server policy as described in [TRANSPORT.md](TRANSPORT.md). Demo preferences for theme and favorite cards still work.

## 1.0.0 · 2026-12-29

- Original standalone gallery, 42 card types, four layouts, interactive wireframes and simulator.
- React and TypeScript sources, HTTP and memory transports, generated contracts and the original illustrated guide.
