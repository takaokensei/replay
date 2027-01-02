# Desktop Google sign-in

The Windows candidate a6f8d693 imports firebase-applet-config.json in useAuth and firebase.ts. The packaged page receives the same config from Rust. No workflow override was found. Both Firebase client config APIs initially omitted localhost for asymmetric-rookery-p7jcg (1054476492339). After the owner added localhost in Authentication → Settings → Authorized domains, fresh reads from both APIs included localhost and the Firebase hosting domain. The Google provider issued a Google authorization URI. Do not add a port, wildcard or protocol.

A fresh Chromium session loaded the bundled SDK on an ephemeral localhost server using the Rust HTML template. Continue with Google reached the live Google sign-in page and displayed “Email or phone”. Testing stopped there. No credentials or consent were supplied. The separate negative test intercepted only the Firebase project configuration to omit localhost. Both themes at 1024×768 and 1440×900 showed the specific localhost message instead of a connection failure. Retry and cancel worked against the test server. No visual baseline has been approved.

## Distribution decision

The [Firebase popup flow](https://firebase.google.com/docs/auth/web/google-signin) is a web flow in the default browser. The loopback listener receives a state-bound POST, not an OAuth authorization code. The browser uses in-memory Firebase persistence. The app signs in with the returned credential. Drive read access is separate and checked using [about.get](https://developers.google.com/workspace/drive/api/reference/rest/v3/about/get) requesting only kind. Never capture URLs, callback bodies, identity data or browser state in test evidence.

Keep this bridge for the current candidate. Authorizing localhost trusts a hostname shared by local apps. For broad distribution prefer a dedicated [Google desktop client](https://developers.google.com/identity/protocols/oauth2/native-app) with system browser, ephemeral loopback IP redirect, PKCE S256, state, nonce and a one-shot listener. The native app must perform the code exchange, with no reliance on a client secret for confidentiality. [Exchange the provider credential with Firebase](https://firebase.google.com/docs/auth/web/redirect-best-practices) after confirming the new desktop client audience is accepted. This needs a registered desktop client, reviewed consent screen and approval for restricted Drive scopes. The web client ID is not interchangeable. Keep origin and state checks in the existing bridge.

## Remaining acceptance

On installed Windows, Linux and macOS, the owner must complete Google consent, confirm the Firebase session survives restart, connect Drive separately, list and play an authorized file, renew authorization, sign out and switch accounts. Test partial Drive consent, cancel, timeout, invalid callback and retry. A change to the Firebase domain list requires a new sign-in attempt, not reinstallation.
