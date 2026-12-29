# Relay release notes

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
