# Signing demo

A sample app for [Homebase](https://homebase.id): it signs a text with your identity's signing key, in the
browser, and checks a signed envelope somebody gives you. The text and the key are sent nowhere.

It is built in two steps. This is the first:

- **Here now:** the project, and the signed-envelope format in TypeScript (`src/envelope`), with its tests.
- **Still to come:** signing in with Homebase, the Sign screen and the Check screen. Until then the page only
  says what the app is.

## Run it

You need Node 22.12 or newer.

```sh
npm install
npm run dev
```

Open the address `npm run dev` prints.

## Test it

```sh
npm test         # the format: every test vector, and the rules one by one
npm run lint
npm run build    # type-check, then build
```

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
