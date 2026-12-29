# Use Relay in your app

Relay is a React 19 library. It runs in the browser, renders on a server, and changes nothing outside its own area.

## Install

The package is not on npm yet. Download the `.tgz` file from the GitHub release, keep it in your project and install that file:

```sh
npm install ./vendor/kryptobaseddev-relay-ui-1.3.0.tgz
```

React 19 must be installed in your app.

## Set up

```tsx
import '@kryptobaseddev/relay-ui/styles.css'
import { RelayRoot, PinHost, ConnectedCard, lookup } from '@kryptobaseddev/relay-ui'

<RelayRoot theme="dark" style={{ '--relay-card': 'var(--my-surface)', '--relay-purple': 'var(--my-accent)' }}>
  <ConnectedCard spec={lookup.lock} entityId="front-door" transport={transport} access={access} secure size="Medium" />
  <PinHost />
</RelayRoot>
```

- Put every card inside `RelayRoot`. Mount exactly one `PinHost` in the whole app; without it, every PIN request is refused. Outside `RelayRoot`, give it the theme: `<PinHost theme="light" />`.
- Put only Relay parts inside it, because plain buttons and headings in there take Relay's look.
- Every style is limited to `.relay` and every token starts with `--relay-`. The full list is at the top of `src/base.css`.
- `@kryptobaseddev/relay-ui/contract` has the card list, `validate` and `reduce` without any React code. Use it on the server to check the same rules.
- `@kryptobaseddev/relay-ui/testing` has the in-memory transport for previews and tests.
- `@kryptobaseddev/relay-ui/server` and `@kryptobaseddev/relay-ui/better-auth` check PINs on your server. They add nothing to the browser files. See [SERVER.md](SERVER.md).

## Your own cards

| You want | Do this |
| --- | --- |
| Another device of a known kind | `{ ...lookup.storage, id: 'backup-nas', layout: 'storage', label: 'Backup NAS' }` |
| Other units, limits or choices | Replace that field in `fields`: unit, min, max, step, options, labels |
| A new kind of card | Add `render({ spec, size, state, set })` and return `glance`, `main`, and optionally `top` and `extra`. The frame, sizes, connection and PIN protection stay shared |
| Pictures | Pass `artwork`, addresses by track, request title or camera frame. Missing pictures show an icon |

A protected card you draw yourself hides its readings until the PIN opens the view. Set `protectView: false` to show readings and protect only the actions, or `protectView: true` to hide them on any card.

Pass your own card object to `reduce`, not its id. Lists such as drives, ports, cores and samples can have any length from 1 to 1,000. A value that someone sets must land on a step; a value the device reports does not have to. Long lists are drawn as grouped bars.

## Security

The library asks for a PIN and passes it to your server. It never decides. See [ACCESS.md](ACCESS.md) and [TRANSPORT.md](TRANSPORT.md) for the server's duties and [SERVER.md](SERVER.md) for the ready-made server part. The PIN address must be HTTPS. Only localhost may use HTTP. The demo's in-browser PIN store is not part of the package.
