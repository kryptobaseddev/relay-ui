# Relay access control

Use **Access control → Set up owner** to explore the simulator. Use disposable sample PINs only. There is no factory PIN. Reloading the page clears profiles, changed access settings, retry state and activity. A shared HTML copy starts with fresh demo data.

## Walk through a household

1. Create an owner with a unique name and a 4, 6 or 8-digit PIN. Press the check mark, then enter the same PIN again. A mismatch clears both entries. A protected action started before setup prompts again for that specific action.
2. Under **Users & rules**, choose **Add user**. Verify as the owner, then set the member's name and PIN. Members can use any protected demo card. Only the owner can change settings, enable or disable members, change a PIN or remove a member. The owner stays enabled.
3. Under **Card access**, search for a card and change **Secure**. The same setting is available below its gallery tile and in the inspector. Confirm the change with the owner PIN. Each demo card type shares one policy and snapshot across its four layouts. The door lock and alarm start protected.
4. On **Door lock**, choose **Unlock door**, select a profile and enter its PIN. Try locking it again. On **Alarm panel**, test Home, Away and Disarmed. Each change prompts separately. Cancelling leaves the state untouched.
5. Review **Activity** and filter by user. Compare it with **Event log**. An accepted check means the user verified the intent. The command response tells you whether the entity actually changed.

### Which operations need a check?

| Protected surface | Trigger | Result |
| --- | --- | --- |
| Writable control | Switch, discrete action or committed continuous input | One check for that change. State remains visible. |
| Read-only sensor | Unlock view | Show a reading for up to 60 seconds. |
| Camera | Unlock view or change privacy | Use a timed view and a separate check for each command. |
| Inspector | Simulate a command | Uses the same path as the gallery. |
| Simulator administration | Replace or reset protected data | Requires an owner check. |
| Access settings | Change security, people or rules | Requires an owner check after first enrollment. |

Use **Hide now** to close a view early. Hiding the tab also closes temporary views. Changing profiles on the keypad clears pending digits. Disabling or removing a member or changing a PIN closes open demo views. A temporary view never authorizes a write.

### Keypad and feedback

Press digits or tap keys. **Backspace** removes one digit, **Reset** or **Delete** clears the entry, and the check mark or **Enter** submits a complete code. **Escape** or the close button cancels at any time, also while a PIN is being checked. The keypad follows the selected profile's length. PINs are strings so leading zeros survive. The user selects an identity explicitly. Codes are never used to look up or identify a person.

In a short landscape viewport, the prompt moves beside the keypad. A failed check clears the digits, shakes the indicators and announces the error. Reduced motion retains the text and color feedback. During a timeout, the selected user's controls stay disabled and show a countdown. A different enabled user may still verify.

## Configure retry rules

The owner can set values under **Users & rules**. For a custom simulator, initialize one shared instance as in [src/access.ts](src/access.ts).

```ts
import { PinVault, type PinPolicy } from './src/PinVault'

const policy: PinPolicy = { attempts: 3, retrySeconds: 30 }
const vault = new PinVault(policy)
```

| Option | Integer range | Default | Effect |
| --- | --- | --- | --- |
| `attempts` | 1–10 | 3 | Failed checks before that user's timeout starts |
| `retrySeconds` | 1–3600 | 30 | Time until that user may try again |

Failures follow the user across all cards. Resetting the input, switching users or closing the dialog preserves the counter. An accepted check or an expired timeout clears that user's failures. Changing the user's PIN resets their counter too. Changing the policy preserves active deadlines. Lowering the limit may immediately lock a user with enough prior failures.

## Use the components

Mount one `<PinHost />` in the app and import `@kryptobaseddev/relay-ui/styles.css`. The simulator's administration page also uses `src/studio.css`. Keep a single active request per host. Concurrent requests fail closed.

| Interface | Input | Output |
| --- | --- | --- |
| `enrollPin` | Title, subject, optional name and length, asynchronous `create(name, first, repeat)` | Created or updated profile ID, or `null` on cancellation |
| `requestPin` | Title, subject, allowed profiles, asynchronous `verify(id, pin)`, optional attempt count, icon, owner label and abort signal | Verified profile ID or `null` |
| `verify` callback | Selected ID and digit string | `{ok, message, remaining, lockedUntil}` with an epoch-millisecond deadline or 0 |
| `vault.users` | Session query | ID, name, role, enabled flag, code length, failures, deadline and last verification time |
| `vault.history` | Session query | Up to 200 events, newest first, with time, user ID, display name, card ID, action and outcome |
| `gatewayPrompt` | Profile provider and operation label function | Shared prompt bound to the trusted service's verification callback |

Supply only eligible profiles to the prompt. The `ownerOnly` label communicates the role requirement. The verifier must independently enforce it. Provide an action label that describes the exact entity and proposed value. The local simulator routes controls through `issue` in [src/simulator.tsx](src/simulator.tsx). Adding an ordinary writable catalog card gives it the same protection path. Update `protectsView`, the manifest and the connected wrapper together for a new sensitive writable surface.

The local vault stores salted verifiers in memory. PIN strings exist briefly while entering and checking them. No method returns a stored PIN. Access events omit PINs and verifiers. Management events identify the owner and describe the affected member. The event log retains up to 100 simulator events. Its display and export redact payloads for currently secured cards. Treat the logs and profile names as private.

## Connect a real hub

The browser simulator is a design and testing tool. Anyone controlling the tab can reset its state. Keep real users, credentials and device feeds out of demo assets.

[SERVER.md](SERVER.md) describes the ready-made server part: a plain library and a Better Auth plugin that do the duties below. Its retry rules are stricter than the simulator's. It counts for each signed-in person and PIN, and for all people together. The wait doubles up to an hour, and only an owner with a fresh sign-in can end it early. After 50 wrong tries in total a PIN is switched off until there is a new one. People may change their own PIN with the current one and a fresh sign-in. When it is not known whether a device obeyed, the card says so and asks to look at the device before trying again.

Use [TRANSPORT.md](TRANSPORT.md) for an end-to-end React client example and the HTTPS request contract. Load access policy and eligible profiles for each **entity ID** from the authenticated service. Set `secure` explicitly on each protected `ConnectedCard` and share an `HttpGatewayAccess` instance. PINs work only on a page over HTTPS or on localhost. The bare `HubCard` component renders UI. Its caller is responsible for enforcement.

The gateway must authorize enrollment, profile access, settings, reads and writes. Enforce retry limits across sessions, validate the requested intent and revision, and atomically consume an expiring, single-use grant. Reject unapproved direct requests even if a client disables a toggle. Protect media delivery separately. Record the actor, entity, request ID, authorization result and command outcome on the server. Exclude submitted PINs, grants and credentials from logs and analytics. Supply your own hardware adapters, and either the server part or your own gateway.

Further reading includes OWASP's [authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html), [authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) and [logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).
