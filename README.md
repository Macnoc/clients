# Macnoc CLI and SDK

The source of [`macnoc`](https://www.npmjs.com/package/macnoc), the command line, and
[`@macnoc/sdk`](https://www.npmjs.com/package/@macnoc/sdk), the TypeScript SDK, as they
are published to npm. Both are MIT licensed.

This repository is a read-only mirror. We build Macnoc in a private repository and copy
these folders here whenever they change on our main branch, so you can read what
`npx macnoc` runs on your machine, and in your coding agent, before you let it ask you for
approvals.

- [`cli/`](cli/): the `macnoc` command. Docs: https://macnoc.com/docs/cli/
- [`sdk/`](sdk/): the TypeScript SDK. Docs: https://macnoc.com/docs/sdk/

The tests run in the private repository against the real API, so they aren't here, and the
folders don't build on their own. The CLI on npm is one unminified file,
`macnoc.mjs`, so you can also read exactly what you install.

Found a bug? Write to hello@macnoc.com. For a security problem, see
https://macnoc.com/legal/security/.
