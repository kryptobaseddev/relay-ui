# Plan: the server part of PIN protection

Status: proposal. Nothing here is built. Relay today has the keypad and the client half of the protocol. A host must supply the server half.

## What a PIN is for
A PIN is a quick extra check on a screen that is already signed in, such as a shared wall tablet. It is never a way to sign in, and it never replaces a stronger check that the host already requires, such as a fresh sign-in or an approval of an exact change.

## Two parts
1. `relay-ui/server`: no framework. It takes a storage adapter, a clock and a secret, and offers enroll, change, disable, verify and spend. It uses the same card contract as the client.
2. A Better Auth plugin built on it: its own tables, the endpoints below, and the signed-in session and organization from Better Auth. Other sign-in systems use part 1 with their own session check.

## Rules
- Every call needs a valid session, and the server decides which people and which cards that session may use.
- A PIN is stored only as a slow, salted hash with a secret kept outside the database. Four digits have 10,000 possibilities, so the hash alone is not protection: the limits below matter most.
- Failures count per person across all screens, are saved, and survive a restart. Waiting time grows with repeated lockouts. A person can be locked out by someone guessing on purpose, so the owner can reset it after a fresh sign-in.
- A correct PIN gives one permission: one person, one session, one device, one action with its exact values, one expected revision. It lasts seconds, is stored as a hash, and is used up in the same database transaction as the command record.
- The server refuses a protected action without it, whatever the client claims. The list of protected cards lives on the server.
- Creating, changing or removing a PIN, changing limits, and turning protection off need a fresh sign-in or passkey, not a PIN.
- The log keeps who, what, when and the result. Never the PIN, the permission or request bodies.
- AI and machine keys can never enter a PIN or receive a permission.

## Endpoints
`GET profiles` (only people allowed for that card), `POST entities/{id}/grants`, `POST entities/{id}/commands` with the permission, `GET entities/{id}` with the permission for protected views, and owner-only management.

## Before it ships
Tests for two screens at once, replay, expiry, changed values, restart during lockout, another organization, a removed person and clock changes. An independent security review. Schema changes must be reversible.
