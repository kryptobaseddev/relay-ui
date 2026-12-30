# Roadmap

Order can change. Each step ships as its own version.

| Version | Contents |
| --- | --- |
| 1.2 | Installable library, scoped styles, lists of any length, own cards, server rendering, larger touch areas |
| 1.3 | Server part of PIN protection and the Better Auth plugin. See [SERVER.md](SERVER.md) |
| 1.4 | Read-only cards, missing readings shown as unknown, the age of a reading, a Details control, cards that fill their container, 44 px touch areas, request IDs on plain HTTP |
| 1.5 | One card for several like devices: tabs for two to four, a searchable picker for more, a mark when a hidden one needs attention. The person chooses what is face up |
| 1.5 | Covers say open or closed, not only a percentage |
| 1.5 | The compact light shows its state as the large text |
| 1.5 | Larger slider areas for a mouse |
| 1.5 | The large value style and the wording of the age line are exported for own cards |
| 1.5 | `ConnectedCard` shows Preview and Saving without moving the page |
| 2.0 | Facts and faces. Each value declares what it means (used, total, target, measured, progress), when it was seen, and whether it is known. A card is about one thing and shows one or more faces: Reading, Control, Capacity, Trend, Units, Progress, List, Media, Decision. Lists become real rows. `requestPin` and `enrollPin` refuse a page that is not on HTTPS or localhost; 1.4 only warns |
| 2.x | Attention strip: a slim alert that opens in place, and never says all clear when something was not checked |

## Known limits in 1.4
- Relay has no screen for managing PINs on a real server yet. The endpoints and the client are there.
- Event lists, queues and checklists have a fixed set of rows. Real rows come with 2.0.
- The camera card shows LIVE for any picture, also a still one.
- Card heights are fixed per size, except with `fill`. Very long names are cut with the full text on hover only.
- Small print has tight line spacing and some colours are not tokens yet.
- Previous and next in the player step through the choices in the card, not a real queue.
- Sliders, dials, plus and minus wait a quarter of a second for the last movement. A change is lost if the page closes within that time.
- Ports, bays, checkboxes and the number field can be smaller than 44 px on touch screens.
