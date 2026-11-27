# @pathstory/web

Framework-independent ESM and TypeScript SDK for PathStory. Build it from the repository root with `pnpm sdk:build`. Use the package as a pnpm workspace dependency. The SDK and its contract package are versioned for local builds.

```ts
import { createPathStory } from "@pathstory/web";

const analytics = createPathStory({
  projectId: "demo-store",
  endpoint: "http://localhost:8000/v1/collect",
  allowedEvents: ["page_viewed", "product_viewed", "add_to_cart"],
});

analytics.setConsent("granted"); // Feed the host's current opt-in choice.
analytics.page({ route: "/catalog" });
analytics.track("product_viewed", { product_id: "p-12", category: "furniture" });
await analytics.flush();
analytics.setConsent("denied");
```

- `track` returns whether the SDK queued a typed event. Invalid names, missing properties, and extra properties are rejected.
- `page` strips search and hash and deduplicates consecutive supported routes. Call it from your router when appropriate.
- `identify` requires `allowIdentify: true`, granted consent, and a host-issued opaque identifier in `person-<UUIDv4>` format. The host is responsible for authorization and its identity policy.
- `reset` clears queued data and rotates IDs on the next event. `setConsent("denied")` also disables future tracking until consent is granted again. `dispose` tears down the SDK.
- The in-memory queue holds 100 events and each request sends up to 25. `flush()` drains eligible queued events in batches and shares any active flush. Failed delivery receives up to three attempts using the original UUID. Visibility changes trigger best-effort delivery with credential-free keepalive requests. `onDiagnostic` exposes queue and acknowledgement status to the host.
- The host owns consent evidence and any data deletion request. An already accepted event needs a server-side deletion. The public project identifier and origin check provide collection routing and rate limits.
