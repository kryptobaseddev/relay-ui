# Relay · Home hub card kit

Relay is a React and TypeScript library for exploring home hub interfaces with simulated entities. The 42 card types use four sizes and two rendering modes. The demo has no connection to a home network or device.

**Version 1.4** adds read-only cards, honest gaps for missing readings, the age of a reading, a Details control, cards that fill their container and 44 px touch areas. See [Use Relay in your app](LIBRARY.md#show-what-is-known). Version 1.3 added the [server part of PIN protection](SERVER.md), with a Better Auth plugin. Version 1.2 turned the kit into an installable library. See also the [roadmap](ROADMAP.md). Version 1.1.0 added centralized PIN access for every card. Start with [Access control](ACCESS.md), see the [release notes](CHANGELOG.md) or [connect the local Git repository to GitHub](VERSIONING.md). Keep the hidden `.git` and `.github` folders when extracting the kit.

## Start a review

Open the standalone HTML file in a modern browser. It runs from disk without a server. If using the source package, build it with the commands below and open `dist/index.html`.

1. Choose a category or search by entity, action or field. Press / to focus search. Use the star to keep a shortlist on this browser.
2. Click a card name to compare its four layouts side by side. Change the thermostat target in one size and watch all sizes update. Toggle Wireframe to see the interactive regions.
3. Click the code icon under a card for its I/O contract. Edit the current input in the JSON editor and choose **Apply input**. For a useful failure case, set NAS capacity below the total stored data. Use **Load current** to bring back the latest valid snapshot.
4. Try approving a request. The decision becomes final for that sample until reset. Open **Access control → Set up owner** and enter a sample PIN twice. Lock and alarm actions require a PIN by default. Use **Card access** to change protection and **Activity** to review attempts by user. Open **Event log** to compare command arguments, expected revisions and accepted snapshots.
5. Use **Share** to send an offline HTML copy or the machine-readable catalog. Copies start with default demo values. The command log, edited snapshots, PIN profiles and access changes stay in the original tab. Reloading clears all four. Use **Export log** separately if you want to include the session history.

Large and medium previews expose more detail than the smaller surfaces. Each caption opens the same inspector in every size. Time-window selectors, port and drive selection, favorites and inspection are local UI choices. They do not issue device commands.

## Run from source

Use Node.js 22.18+ or 24+ and npm. Dependencies include React, React DOM, TypeScript and esbuild.

```sh
npm ci
npm test
npm run build
npm run preview
```

The last command serves the build at http://127.0.0.1:4173 on a machine that permits local listeners. You may also open the built HTML directly. Run `npm run reference` to regenerate the Markdown and JSON from the same spec objects as the React views. The test suite validates sample data, renders all card variants and checks retry rules, user tracking, protected reads and gateway commands using simulated time and stubbed HTTP responses.

## Use in a hub

- **Controlled view** — render `HubCard` with a spec, size, complete state, send callback and optional wireframe flag. The sending function receives an action and flat args object.
- **Connected view** — pass a transport and entity ID to `ConnectedCard`. See [the integration guide](TRANSPORT.md) for a sample. The connected wrapper checks the state, stages continuous inputs and provides a reconnect action. The gallery uses its own memory bus for inspection and event history.
- **State and commands** — the [card reference](reference/Card-reference.md) lists every field, unit, action, layout priority, endpoint and example. [Relay-catalog.json](reference/Relay-catalog.json) is its machine-readable counterpart. Entity IDs in examples match the demo card IDs. Real installations can map several IDs to one type.
- **Styles** — include both base and card CSS. The base stylesheet includes a document reset, common utility classes and theme tokens. Scope those rules in a host with its own CSS reset. Set the document root's data-theme attribute to light for the light palette. Include pin.css for the keypad. The gallery's navigation and dialogs use the separate studio stylesheet.
- **Artwork** — load JPG and SVG as URLs. esbuild embeds them here. The demo camera uses an original generated still, the album and poster are vector artwork, and the player has no audio. Replace the media fixture and supply a camera integration for hardware.

### Files to extend

| File | Responsibility |
| --- | --- |
| src/catalog.ts | Categories, scale, initial state, field constraints, actions and state transitions |
| src/manifest.ts | Versioned JSON handoff and action samples |
| src/Card.tsx | Controlled cards and size-specific layouts |
| src/Visuals.tsx | SVG dial, time-series plots, bar charts and meters |
| src/Icon.tsx | Local line icons |
| src/transport.ts | Transport, in-memory simulator and fetch adapter |
| src/PinPad.tsx and src/pin.css | Shared setup, confirmation and verification overlay |
| src/PinVault.ts and src/access.ts | Session profiles, retry rules, verification and timed views |
| src/AccessPanel.tsx | Profile, policy, card security and activity panels |
| src/GatewayAccess.ts | Client adapter for HTTPS authorization and protected operations |
| src/ConnectedCard.tsx | React subscription lifecycle and command reconciliation |
| src/simulator.tsx | Demo state, bounded event log and timers |
| src/main.tsx and src/Studio.tsx | Catalog shell, inspector, documentation and exports |

## Extend the catalog

1. Register a unique card ID, category, title, icon, accent, four layout descriptions and field definitions. Use a distinct action name per writable field. Provide a matching sample for every required input.
2. Handle the ID in HubCard. Reserve the glance output for Small and the extra footer for Large. Put one frequent action in Compact. Avoid placing essential alerts exclusively in the expanded footer.
3. Add cross-field constraints to validate and any derived changes to reduce. The gateway remains responsible for all authorization, validation and command conflict handling.
4. Run tests, regenerate the reference and inspect both themes. Test extreme values, long text, keyboard controls, stale updates and disconnections before using the card with real data.

## Rebuild the illustrated guide

The optional guide build uses Playwright Chromium, Python 3 with ReportLab, and Arial and Courier New on macOS or Liberation Sans and Mono in the Linux liberation2 folder. Run from the project root after installing the regular dependencies. Use a Python virtual environment for the optional dependency.

```sh
npm install --prefix guide --no-save --package-lock=false playwright
guide/node_modules/.bin/playwright install chromium
python3 -m venv .guide-env
.guide-env/bin/python -m pip install reportlab
npm run reference
npm run build
node --experimental-strip-types guide/gallery.mjs
node guide/capture.mjs
.guide-env/bin/python guide/guide.py
```

The generator captures synthetic profiles and sample PIN interactions in a new browser context. The PDF is written to `guide/Relay-Card-Guide.pdf`. Review the index, page totals, card dimensions, contract text and example activity before publishing. After adding cards, adjust the guide page references in `guide/guide.py`.

## Simulation boundary

The demo keeps all entities in memory. Local storage holds the theme and favorites when available. The player advances once per second and stops after 3 minutes 48 seconds. Download progress uses a 30× clock and a real-rate ETA. Backups advance four percent per tick. Sensors and charts use fixed sample values until replaced. The event log keeps up to 100 manual actions, input updates and individual resets. Timers do not fill the log.

Physical integrations require a gateway implementing the proposed protocol or a custom adapter. The sample does not implement device discovery, persistent job execution, production authentication, a streaming camera pipeline or remote access. Review [TRANSPORT.md](TRANSPORT.md) before connecting live devices.

## License

The source is public under the [PolyForm Noncommercial License 1.0.0](LICENSE), in all versions in this repository. Use it, change it and share it for any noncommercial purpose, such as your own home. Commercial use is not permitted. Bundled third-party parts keep their own licenses, see [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).
