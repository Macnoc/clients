# @macnoc/sdk

A small typed client for the [Macnoc](https://macnoc.com) API. Use it to send push
notifications to your team's phones and ask them for approvals with
[\ping](https://macnoc.com/ping/), and to check that a webhook really comes from Macnoc.

The types are generated from the API's OpenAPI document, so every path, parameter and
response is checked by TypeScript. It's the same client our own dashboard and
[CLI](https://www.npmjs.com/package/macnoc) use.

```bash
npm install @macnoc/sdk
```

It's ESM, runs on the standard `fetch` and has one dependency,
[openapi-fetch](https://openapi-ts.dev), whose `GET` and `POST` calls you'll see below. It
works in Node.js 20 or newer, Cloudflare Workers, Deno and Bun.

## Creating a client

Create an [API key](https://macnoc.com/docs/#api-keys) in the dashboard, or with
`npx macnoc keys create`, and pass it in:

```ts
import { createMacnocClient } from "@macnoc/sdk";

const macnoc = createMacnocClient({ apiKey: process.env.MACNOC_API_KEY });
```

| Option | What it does |
| --- | --- |
| `apiKey` | An API key, sent as `Authorization: Bearer`. |
| `baseUrl` | Default `https://api.macnoc.com`. |
| `timeoutMs` | Longest wait for one attempt, in milliseconds. Default `45000`, or `false` for no limit. |
| `retry` | Retry settings (`retries`, `baseDelayMs`, `maxDelayMs`), or `false` to turn retries off. |
| `fetch` | Your own `fetch`, for tests or proxies. |
| `userAgent` | Sent as `User-Agent` where the runtime allows it. |
| `headers` | Extra headers on every request. |
| `credentials` | For browser code that signs in with the dashboard's session cookie. |

## Sending a ping

```ts
import { createMacnocClient, isHeld, unwrap } from "@macnoc/sdk";

const macnoc = createMacnocClient({ apiKey: process.env.MACNOC_API_KEY });

const sent = unwrap(
  await macnoc.POST("/v1/ping/messages", {
    body: { channel: "deploys", title: "Deploy finished", priority: "normal" },
  }),
);
if (isHeld(sent)) console.log("Macnoc is down, so this goes out later");
else console.log(sent.id, sent.channel.slug);
```

Each call returns `{ data, error, response }`. `unwrap` returns `data`, or throws a
`MacnocError` when the API answered with an error. Leave out `channel` to send to the
team's first channel.

## Asking for an approval

```ts
import { createMacnocClient, isHeld, unwrap } from "@macnoc/sdk";

const macnoc = createMacnocClient({ apiKey: process.env.MACNOC_API_KEY });

const asked = unwrap(
  await macnoc.POST("/v1/ping/approvals", {
    body: { channel: "deploys", title: "Deploy api v2.4.1 to production?", timeout: 600 },
  }),
);
// Held during an outage: it has no id yet, so there's nothing to wait for.
if (isHeld(asked)) throw new Error("Couldn't ask: Macnoc is down.");

let approval = asked;

// Each request waits up to 30 seconds for an answer.
while (approval.status === "pending") {
  approval = unwrap(
    await macnoc.GET("/v1/ping/approvals/{id}", {
      params: { path: { id: approval.id }, query: { wait: 30 } },
    }),
  );
}

const chosen = approval.options.find((option) => option.id === approval.outcome);
if (chosen?.kind !== "approve") throw new Error(`Not approved: ${approval.status}`);
```

Go ahead only when the chosen option's kind is `approve`. Denied, timed out and canceled
approvals all end up in the `throw`. The body can also carry 2 to 4 `options` of your own
(`{ id, label, kind }`, where `kind` is `approve`, `deny` or `neutral`), a
`timeout_outcome` naming the option that applies when nobody answers, and
`require_biometric: true` to make answering need Face ID or a fingerprint.

If Macnoc's API is down, its edge holds sends and answers `202` with
`{ buffered: true, request_id, idempotency_key }` instead of the message or approval.
`isHeld` is true for that answer, and the types make you check it before you read the
message's fields. A held message still goes out once the API is back. A held approval has
no id yet, so code that waits for an answer should treat it as "couldn't ask". The [API docs](https://macnoc.com/docs/api/#when-we-are-down) have
the details.

## Errors

```ts
import { MacnocError, unwrap } from "@macnoc/sdk";

try {
  unwrap(await macnoc.POST("/v1/ping/messages", { body: { title: "Hi" } }));
} catch (error) {
  if (error instanceof MacnocError && error.code === "quota_exceeded") {
    // error.status is 429, and error.problem says which limit and when it resets
  } else {
    throw error;
  }
}
```

`MacnocError` has the HTTP `status`, a stable [error `code`](https://macnoc.com/docs/errors/)
and the whole `problem` body (RFC 9457), including the `request_id` to quote when you
contact us. Validation errors list each bad field in `problem.issues`. A network failure
that outlasts the retries is thrown by `fetch` as it is, and a timeout as a
`MacnocTimeoutError`.

## Time limits

Each attempt gets 45 seconds, which leaves room for the 30 seconds you can wait for an
approval. When someone is waiting for your code, set tighter limits, for example
`timeoutMs: 5_000` and `retry: { retries: 1 }`. You can also pass your own `signal` to a
single call; once it aborts, the client stops and doesn't retry.

## Retries and idempotency

The client retries network errors, timeouts, `429` and `502` to `504` up to 3 times, waiting
longer each time and honouring `Retry-After`. It only retries requests that are safe to repeat:
reads, and sends with an `Idempotency-Key`.

`POST /v1/ping/messages` and `POST /v1/ping/approvals` get an `Idempotency-Key`
automatically, so a retried send never goes out twice. Set the header yourself to keep it
the same across restarts of your own code:

```ts
await macnoc.POST("/v1/ping/messages", {
  body: { title: "Nightly backup finished" },
  headers: { "Idempotency-Key": `backup-${new Date().toISOString().slice(0, 10)}` },
});
```

## Verifying webhooks

`verifyWebhook` checks a [webhook](https://macnoc.com/docs/webhooks/)'s signature and age.
It uses Web Crypto, so it works the same in Node.js, Cloudflare Workers, Deno and Bun:

```ts
import { verifyWebhook } from "@macnoc/sdk/webhooks";

export async function POST(request: Request) {
  const body = await request.text();
  const check = await verifyWebhook({
    body,
    signature: request.headers.get("macnoc-signature"),
    secret: process.env.MACNOC_WEBHOOK_SECRET ?? "",
  });
  if (!check.ok) return new Response(null, { status: 400 });
  const event = JSON.parse(body);
  // ...
  return new Response(null, { status: 204 });
}
```

Pass the body as text, exactly as it arrived. A failed check says why in `reason`:
`malformed`, `expired` (more than 5 minutes off) or `mismatch`.

## Types

The API's schemas are exported as types, so your own code can use the same shapes:

```ts
import type { Approval, Channel, Held, Message } from "@macnoc/sdk";
```

`@macnoc/sdk/schema` has the raw generated `paths` and `components` types, and
`@macnoc/sdk/device-flow` the polling loop of the OAuth device flow that `macnoc login`
uses.

## More

- SDK docs: [macnoc.com/docs/sdk](https://macnoc.com/docs/sdk/)
- Every operation the client can call: [macnoc.com/docs/api](https://macnoc.com/docs/api/)
- Questions and bug reports: hello@macnoc.com

Macnoc stores your account, messages and approvals in the EU (Frankfurt). The
[privacy policy](https://macnoc.com/legal/privacy/) has the details.

## License

MIT
