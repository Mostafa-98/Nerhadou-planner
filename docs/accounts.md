# Rep accounts (Firebase)

Each rep signs in and sees only their own data. The account backend is Firebase
under the project owner's own Google account (free Spark plan), so there is no
extra service for the owner to sign up to.

## How it works

- `src/firebase/config.js` holds the public web config. While it is empty the app
  runs exactly as before: no sign-in screen, everything stays in the browser.
- `src/auth/` holds the sign-in screens and the auth state (`AuthProvider`).
  Email + password and Google sign-in are both supported.
- `src/utils/userData.js` mirrors the app's `visit-planner-*` localStorage keys
  into `plannerUsers/{uid}/data/{key}` in Firestore, and back on sign-in.
  localStorage stays the working copy, so the app still opens and works when the
  connection drops; Firestore's own cache queues writes made offline.
- The first time an account is used on a browser that already has planner data,
  the app asks whether to move that data into the account.
- Signing out clears the device copy, so the next person on that browser starts
  from their own account (or from the empty guest mode).
- Guest mode ("try it without an account") keeps everything on the device, as
  before, and syncs nothing.

## Console setup (once, on the project owner's Google account)

1. console.firebase.google.com -> Create project (Google Analytics off).
   Stay on the Spark (free) plan; no card.
2. Add a Web app, copy the `firebaseConfig` values into `src/firebase/config.js`.
3. Authentication -> Sign-in method: enable Email/Password and Google.
4. Authentication -> Settings -> Authorized domains: add `mostafa-98.github.io`.
5. Firestore Database -> Create database -> Native mode -> Production mode.
6. Firestore -> Rules: paste `firestore.rules` from this repo and publish.

## Data layout

```
plannerUsers/{uid}/data/{storageKey}   { value: <JSON string>, chunks: 0 }
plannerUsers/{uid}/data/{storageKey}#n { value: <part> }        # only when a value exceeds ~250k characters
```

Security rules allow a request only when `request.auth.uid == uid`, so the
per-user split is enforced by the database, not by the UI.

## Limits worth knowing

- Spark plan: 1 GiB stored, 50k document reads and 20k writes per day. Writes are
  debounced per key (1.2 s), so ordinary use is far below that.
- A single document is capped at 1 MiB; large values (a full generated plan) are
  split across `key#0`, `key#1`, ... automatically.
- Firestore region is chosen at creation and cannot be changed later.
