# TAPProof

**Use it now: [tapproof.netlify.app](https://tapproof.netlify.app)**

[![Live demo](https://img.shields.io/badge/live_demo-tapproof.netlify.app-1b5fae)](https://tapproof.netlify.app)
[![License: MIT](https://img.shields.io/badge/license-MIT-17703f)](LICENSE)
[![Tests: 254 passing](https://img.shields.io/badge/tests-254_passing-17703f)](tests)

![TAPProof teaser: one character of a signed response changes, 32 of its 139 signed bytes change with it, and the check ends in a binding failure.](docs/tapproof.gif)

TAPProof checks [TAP-13](https://github.com/TapeOutProtocol/TAPs/blob/527477ecb7cf68ee9e86d8292669d57fe1680572/TAPs/TAP-13.md) signed responses from TapeOut container services. Paste a response and the request you sent, and it shows who signed the response, whether it answers your request, and exactly which check failed if one did.

Everything runs in your browser. There is no wallet connection, and it never asks for a private key. The built page blocks all connections to other servers.

## Run it yourself

You need [Node.js](https://nodejs.org) 22 (22.12 or later), 24 or 26.

```sh
git clone https://github.com/minhajsharif/TapProof.git
cd TapProof
npm install
npm run dev
```

Open the address it prints. An official example is already loaded.

On Windows, if PowerShell says running scripts is disabled, use `npm.cmd` instead of `npm`.

## Check your own response

Fill in:

- **Response you got:** the response body and, if you have it, the HTTP status.
- **Request you sent:** the id, method and params from your own records. Don't copy them from the response, because that would defeat the check.
- **Who you expect:** the service container, and the signer that TAP-11 gives for it.
- **When to check:** leave this empty for the current time.

TAP-13 rejects responses more than 300 seconds away from the time of checking, so a saved response usually fails as too old. The signature result is shown separately. To check the response as of when it was signed, choose **Use response time**.

## What it shows

- **Overview:** the outcome and its reason, with the form below. A ring shows the 139 signed bytes as holes. **Change one character** alters the response, runs the check again and marks the signed bytes that changed in red.
- **Checks:** the seven client checks of TAP-13 section 8, in order, and the one that decided the outcome.
- **Signed data:** which fields the signature covers (`block`, for example, isn't signed), then canonical JSON, the 139-byte preimage, both Keccak-256 hashes and the recovered signer.
- **Tampering lab:** 15 changes to a valid response, each with its result and the reason.

The outcomes are the ones TAP-13 defines:

| Outcome | Meaning |
|---|---|
| Accepted result | The expected signer signed this result for this request |
| Accepted error | The expected signer signed this error for this request |
| Own request malformed | The expected signer refused the request as malformed |
| Binding failure | The response doesn't match the request, isn't fresh, or isn't signed by the expected signer |
| Transport failure | The response isn't a signed envelope, so nothing in it can be trusted |
| Rate limited | The HTTP status was 429 |

## What a valid signature doesn't prove

A match shows that the address you entered signed this answer, to this request, for this container, at this time. It doesn't show that:

- the answer is true
- TAP-11 authorizes that signer. TAPProof doesn't look this up
- the service behaved honestly

Contract signatures (EIP-1271) aren't supported, because checking them needs access to the chain.

## Use the engine in code

The engine in `src/engine` doesn't depend on React. It isn't published as a package yet.

```ts
import { verifyResponse } from "./src/engine";

const report = await verifyResponse({
  container: "0x86DDaEF00401E3F10418398D67D7189fc458eA95",
  signer: "0x1563915e194D8CfBA1943570603F7606A3115508",
  request: { id: "req-1", method: "blockNumber", params: "{}" }, // params is JSON text
  response: responseText,
  httpStatus: 200,
});

report.outcome; // "accepted result", "binding failure", ...
report.reason; // why, in one sentence
report.steps; // all seven checks
report.signature; // the signature result, even when an earlier check decided the outcome
```

If one of your own values is unusable, such as a badly formed address, it throws a `VerifyInputError` that names the field.

## Where it goes beyond the spec text

- **Both `result` and `error` present:** rejected, because TAP-13 section 4 says each is present exactly when `ok` calls for it.
- **Deep nesting:** JSON nested more than 500 levels deep is rejected. This is TAPProof's own limit, so that hostile input can't crash it.

## Development

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app with live reload |
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks the types |
| `npm run build` | Checks the types and builds into `dist` |
| `npm run preview` | Serves the build |

The tests run every case in the official TAP-11 and TAP-13 test vectors. Those files are in `tests/fixtures` and must stay byte-for-byte identical to upstream commit `527477e`. Each folder's `manifest.json` records the source and hashes.

## Hosting

The live site is built by Netlify from `main`, using the settings in `netlify.toml`. An update is published only if the tests, type check and build pass. Netlify's free plan adds its own badge script to the page. To use TAPProof without it, run it yourself.

## Status

TAPProof is an early version. It follows the TAP-13 **draft** at the commit above, so later changes to the draft may not be covered. It hasn't been audited.

On 23 December 2026 it verified one live response, a `blockNumber` result from `api.tapeapi.fun`. The signer address came from the manifest on the service's website, not from a full TAP-11 lookup on chain. Live signed errors and other services haven't been tried.

## License

TAPProof is released under the [MIT License](LICENSE). The test vectors in `tests/fixtures` are from [TapeOutProtocol/TAPs](https://github.com/TapeOutProtocol/TAPs), released under CC0 1.0.
