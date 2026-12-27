# Signing demo

A sample app for [Homebase](https://homebase.id): it signs a text with your identity's signing key, in the
browser, and checks a signed envelope somebody gives you. The text and the key are sent nowhere.

- **Sign:** sign in with your Homebase identity, type a text and press Sign. The app asks "Sign this as
  you.example.com?" and then shows the signed envelope as JSON, to copy or download.
- **Check:** paste a signed envelope. The app says whether it is intact, what it holds, who signed it, and for
  each signer whether the key in the signature is the one that identity publishes today. Checking needs no
  sign-in. To learn a signer's key the app asks that identity's server for its public signing key; nothing else
  leaves the browser.

When you sign in, your identity asks you to let the app sign documents as you. That is all it asks for: no drive,
no contacts. If the app has not been given your signing key, the Sign part says so and links to the app's page in
your owner console.

## Run it

You need Node 22.12 or newer.

Homebase does not take `localhost` as an app's address, so the app has to run under a host name with a dot in
it, over https. The dev server takes its address and certificate from four variables:

| Variable | |
|---|---|
| `DEV_HOST` | the host name, which must point at your machine |
| `DEV_PORT` | the port |
| `DEV_CERT` | the path of the certificate file for that host name |
| `DEV_KEY` | the path of the certificate's key file |

Homebase's own developers use `dev.dotyou.cloud`, which points at 127.0.0.1, with the certificate files in the
root of the [odin-js](https://github.com/homebase-id/odin-js) repo:

```sh
npm install
DEV_HOST=dev.dotyou.cloud DEV_PORT=3020 \
  DEV_CERT=../odin-js/dev-dotyou-cloud.crt DEV_KEY=../odin-js/dev-dotyou-cloud.key \
  npm run dev
```

Then open `https://dev.dotyou.cloud:3020`. Instead of typing the variables each time you can put the four lines
in a file `.env.local`, which git ignores.

Without the variables `npm run dev` runs on `localhost`: checking works there, signing in does not.

## Test it

```sh
npm test         # the format (every test vector, and the rules one by one) and the app's own functions
npm run lint
npm run build    # type-check, then build
```

## Where things are

| | |
|---|---|
| `src/appDefinition.ts` | the app: its id, name, and the one permission it asks for |
| `src/auth` | signing in with Homebase, with the app's zero-knowledge key, which opens the app's copy of your signing key |
| `src/sign` | the Sign screen; `signText.ts` makes the signed envelope for a text |
| `src/check` | the Check screen; `checkEnvelope.ts` works out everything it shows |
| `src/envelope` | the signed-envelope format, below |

The app's signing key, signing bytes and an identity's public signing key come from `@homebase-id/js-lib`
(`getAppSigningKey`, `signEs384`, `getPublicSigningKey`). They know nothing of envelopes.

## The signed envelope

A signed envelope is a JSON document. It holds an envelope that describes what is signed (a name, a hash and a
length for each content), and the signatures of one or more identities on that envelope. The format is described
in `SPEC.md` of `src/apps/Odin.Signatures` in [odin-core](https://github.com/homebase-id/odin-core), where the C#
library lives too.

`src/envelope` is that format in TypeScript. It uses nothing but the browser's Web Crypto: no React, no
network, no other package.

```ts
import {
  checkIntact, checkKeysConfirmed, contentFromBytes, createEnvelope,
  readSignedEnvelope, signEnvelope, writeSignedEnvelope,
} from './envelope'

// Sign: the private key stays with you. You hand over a function that signs bytes with ES384.
const content = await contentFromBytes('message.txt', new TextEncoder().encode('Hello'))
const signed = await signEnvelope(createEnvelope({ type: 'document', contents: [content] }), {
  identity: 'frodo.example.com',
  publicKeyJwk,              // the JSON text of the public key's JWK
  sign: (bytes) => sign(bytes), // gives the raw signature, 96 bytes
})
const json = await writeSignedEnvelope(signed)

// Check: two results, and neither stands in for the other.
const read = await readSignedEnvelope(json)          // throws EnvelopeRefused when it is no signed envelope
const { intact, complete, problem } = await checkIntact(read)
const { keysConfirmed, notConfirmed } = await checkKeysConfirmed(read, currentKeyOf)
```

- **Intact** means the envelope and its signatures are what was signed. It says nothing about whose the keys
  are: anyone can make a key and sign in another's name.
- **Keys confirmed** means every signature carries the key its identity has today. `currentKeyOf` is your
  function: given an identity, it gives the JSON text of that identity's public signing key, or nothing.

### The test vectors

`src/envelope/vectors` is a copy of `src/apps/Odin.Signatures/vectors` in odin-core: 38 files that every
implementation of the format tests itself with. The tests run all of them and count them, so a file that is not
picked up fails the run. When the vectors change in odin-core, copy the folder again.
