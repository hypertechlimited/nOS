# @nos/sdk

Pure TypeScript isomorphic SDK for **nOS** apps and standard PWAs.

## Quick Start

```ts
import { createNosClient, installNosWebCompat } from '@nos/sdk';

const nos = createNosClient({ appId: 'my-app' });
// Optional: transparently upgrade Notification & clipboard APIs for existing PWAs
installNosWebCompat(nos);

await nos.storage.set('greeting', 'hello nOS');
await nos.notify('Ready!', 'success');
```

## Runtime Auto-Detection

`createNosClient()` automatically selects the active runtime driver:
- `nos-host` — Nonce-verified `MessageChannel` / JSON-RPC 2.0 bridge inside nOS.
- `web` — Pure browser fallback (`localStorage`, `Notification`, `BroadcastChannel`, `fetch`, `geolocation`).
- `tauri` / `linux` — Ready for native desktop/session HAL bindings.
