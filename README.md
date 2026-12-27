# Signing demo

A sample app for [Homebase](https://homebase.id): it signs a text or files with your identity's signing key, in the
browser, and checks a signed envelope somebody gives you. A text and the key are sent nowhere; files you sign are
stored in your identity, encrypted in the browser first.

- **Sign a text:** sign in with your Homebase identity, type a text and press Sign. The app asks "Sign this as
  you.example.com?" and then shows the signed envelope as JSON, to copy or download.
- **Sign files:** choose up to five files, 500 MB together at most, each with a name of its own, and press Sign
  and store. The app asks "Sign these files as you.example.com?", makes one envelope that holds every file by its
  name, and stores the files and the envelope together in the app's drive in your identity. What is signed is the
  files' own bytes; what is stored is encrypted, and each stored payload carries a BLAKE3 hash your identity's server
  checks on the way in. The envelope is shown as for a text.
- **Check:** paste a signed envelope. The app says whether it is intact, what it holds, who signed it, and for
  each signer whether the key in the signature is the one that identity publishes today. Paste the text you were
  given with it too, and the app says whether that is what the envelope holds; the two kinds of line break
  count as the same. Checking a pasted envelope needs no
  sign-in. To learn a signer's key the app asks that identity's server for its public signing key; nothing else
  leaves the browser.
- **Check your signed files:** signed in, "Your signed files" lists what the app stored: when, and each file's
  name and size. Check downloads the files and their envelope, opens them, and says for each file whether it is
  what the envelope holds, and for the envelope what it says of a pasted one. An envelope that is not intact is
  compared with nothing: nobody signed what it holds.

When you sign in, your identity asks you to let the app do two things: sign documents as you, and read and write a
drive of its own, "Signed files", which is where the files you sign are stored. It asks for nothing else: no other
drive, no contacts. If the app has not been given your signing key, the Sign part says so and links to the app's
page in your owner console. If it has not been given its drive, storing and listing files show your identity's
refusal.

## What it does not do

- It does not stream an upload. A file is read, hashed and encrypted a piece at a time, but the encrypted copy of
  all files of one signing is held in memory until it is sent: hence the 500 MB. Reading back for a check goes in
  pieces.
- It does not follow other tabs. A tab that is open while another tab signs out, or signs in as somebody else,
  stays as it is until it is loaded again, asks the identity for something, or Sign out is pressed in it.

## Run it

You need Node 22.12 or newer.

Homebase refuses `localhost` as an app's address. So the app runs under a host name with a dot in it, over
https, and the dev server takes its address and certificate from four variables:

| Variable | |
|---|---|
| `DEV_HOST` | the host name, which must point at your machine |
| `DEV_PORT` | the port |
| `DEV_CERT` | the path of the certificate file for that host name |
| `DEV_KEY` | the path of the certificate's key file |

Put them in a file `.env.local` in this folder, which git ignores:

```sh
DEV_HOST=dev.dotyou.cloud
DEV_PORT=3020
DEV_CERT=../odin-js/dev-dotyou-cloud.crt
DEV_KEY=../odin-js/dev-dotyou-cloud.key
```

Then:

```sh
npm install
npm run dev
```

and open `https://dev.dotyou.cloud:3020`. The variables can also be given on the command line, in front of
`npm run dev`.

**Which host name and certificate.** The lines above are what Homebase's own developers use: `dev.dotyou.cloud`
points at 127.0.0.1, and its certificate files are in the root of the
[odin-js](https://github.com/homebase-id/odin-js) repo. Anything else works as well: any name that resolves to
127.0.0.1 (a line in your hosts file does it) and a certificate for that name which your browser trusts.

Without the variables `npm run dev` runs on `localhost`, where signing in does not work.

**Putting it on a web server.** `npm run build` writes a static site to `dist`. Its host must serve `index.html`
for `/auth/finalize` too: that is the address the identity sends the browser back to after a sign-in.

## Test it

```sh
npm test         # the format (every test vector, and the rules one by one) and the app's own functions
npm run lint
npm run build    # type-check, then build
```

## Where things are

| | |
|---|---|
| `src/appDefinition.ts` | the app: its id, name, the one permission it asks for, and its drive |
| `src/auth/installRequest.ts` | what the identity is asked at sign-in: the permission, the drive, and the app's zero-knowledge key |
| `src/auth/auth.ts` | `login` sends the browser to the identity; `startUp` reads what the page shows from the browser's storage when it loads, and on `/auth/finalize` first finishes the sign-in: it keeps the token and the app's zero-knowledge key, which opens the app's copy of your signing key |
| `src/auth/useHomebaseAuth.ts` | the sign-in state of the page: it calls `startUp` once, and loads the page again when Back or Forward brings it back, or when it finds the sign-in it shows is no longer kept |
| `src/sign` | the Sign screen; `loadSigningKey.ts` gets the key, `signText.ts` makes the signed envelope for a text, `signFiles.ts` the one for files, and stores them |
| `src/check` | the Check screen; `checkEnvelope.ts` works out everything it shows for an envelope, `checkSigning.ts` for a stored signing |
| `src/files` | files as payloads, below |
| `src/envelope` | the signed-envelope format, below |

The app's signing key, signing bytes and an identity's public signing key come from `@homebase-id/js-lib`
(`getAppSigningKey`, `signEs384`, `getPublicSigningKey`). They know nothing of envelopes. `axios` is among the
dependencies because js-lib needs it; the app does not use it itself.

Everything with a key (AES, signatures) is done by the browser's Web Crypto. The one exception is hashing a file
a piece at a time, which Web Crypto cannot do: BLAKE3, and the envelope's SHA-256 over a file, come from
[`@noble/hashes`](https://github.com/paulmillr/noble-hashes), pure JavaScript with no dependencies of its own. A
hash has no key to leak.

## Files as payloads

One signing is one file in the app's drive: a payload for each file that was signed (`file0001` to `file0005`) and
one for the signed envelope (`envelope`), all encrypted with one key the app makes, each with an IV of its own.
The names, sizes and types of the files go in the uploaded file's content, which is encrypted; the payloads'
descriptors, which the server stores readable, carry none of them.

| | |
|---|---|
| `chosenFiles.ts` | what one signing takes: five files, 500 MB together, no two with one name |
| `encryptPayload.ts` | one pass over a file, a piece at a time: every piece goes into the BLAKE3 of the plain bytes and through AES-CBC (js-lib's `streamEncryptWithCbc`), and the encrypted piece into the BLAKE3 of the stored bytes |
| `payloadHash.ts` | a payload's `hash` as `docs/payload-hashes.md` in odin-core says: `storedHash` over the encrypted bytes, `contentHash` the plain bytes' hash encrypted with the file's key. Its tests pin the server's own test values |
| `contentInPieces.ts` | the envelope's entry for a file: SHA-256 over a nonce and the bytes, fed by the same pass. So each file is hashed twice, once for the server and once for the envelope |
| `storedSigning.ts` | what is uploaded (`signingUpload`) and what is read back of it (`signingOf`) |
| `readPayload.ts` | a payload's plain bytes read back in ranges. The padding at the end is taken off here, because js-lib's ranged read gives it back as content when a range reaches the payload's end (a whole read strips it) |
| `drive.ts` | the calls to the identity, through js-lib: `uploadFile` with the app's key (`aesKey`) and payloads handed over as already encrypted (`skipEncryption`, with `iv` and `hash`), `queryBatch`, and `getPayloadBytes` with a range |
| `fakeIdentity.ts` | for the tests: an identity's server as far as these calls go, which checks the hashes it is sent |

## The signed envelope

A signed envelope is a JSON document. It holds an envelope that describes what is signed (a name, a hash and a
length for each content), and the signatures of one or more identities on that envelope. The format is described
in `SPEC.md` of `src/apps/Odin.Signatures` in [odin-core](https://github.com/homebase-id/odin-core), where the C#
library lives too.

`src/envelope` is that format in TypeScript. It uses nothing but the browser's Web Crypto: no React, no
network, no other package. To use it in an app of your own, copy the folder (without its tests and `vectors`
if you like) and put it together with js-lib like this:

```ts
import { getAppSigningKey, getPublicSigningKey, signEs384 } from '@homebase-id/js-lib/auth'
import type { DotYouClient } from '@homebase-id/js-lib/core'
import {
  checkIntact,
  checkKeysConfirmed,
  contentFromBytes,
  createEnvelope,
  readSignedEnvelope,
  signEnvelope,
  writeSignedEnvelope,
} from './envelope'

// Sign a text as the signed-in identity. dotYouClient is the app's client after sign-in (src/auth/auth.ts).
// Gives the signed envelope as JSON, or nothing when the app has not been given the signing key.
export async function sign(dotYouClient: DotYouClient, identity: string, text: string): Promise<string | undefined> {
  const key = await getAppSigningKey(dotYouClient)
  if (!key) return undefined

  const content = await contentFromBytes('text', new TextEncoder().encode(text))
  const signed = await signEnvelope(createEnvelope({ type: 'document', subType: 'text', contents: [content] }), {
    identity,
    publicKeyJwk: key.publicKeyJwk, // the public half of the very key that signs
    sign: (bytes) => signEs384(key.privateKey, bytes), // the private key stays where it is: only bytes go in
  })
  return writeSignedEnvelope(signed)
}

// Check a signed envelope: two results, and neither stands in for the other.
export async function check(json: string) {
  const signed = await readSignedEnvelope(json) // throws EnvelopeRefused when it is no signed envelope
  const { intact, complete, problem } = await checkIntact(signed)
  // Nobody is asked about an envelope that is not intact: a key that matches would say nothing about it
  if (!intact) return { intact, complete, problem }

  // This asks every identity the envelope names: limit how many you let it ask (this app asks at most 20)
  const { keysConfirmed, notConfirmed } = await checkKeysConfirmed(signed, getPublicSigningKey)
  return { intact, complete, keysConfirmed, notConfirmed }
}
```

- **Intact** means the envelope and its signatures are what was signed. It says nothing about whose the keys
  are: anyone can make a key and sign in another's name.
- **Keys confirmed** means every signature carries the key its identity publishes today.

Neither looks at the content itself. To check bytes you hold against an entry of the envelope's `Contents`, use
`contentMatches(content, bytes)`, as the Check screen does with a text you give it.

**Which check of the keys to copy.** `checkKeysConfirmed`, as above, gives one yes or no for the whole envelope
and the identities it could not confirm. It throws when an identity cannot be asked. This app shows more: a line
for each signature, which still comes when one identity cannot be reached. For that, copy
`src/check/checkEnvelope.ts`.

### The test vectors

`src/envelope/vectors` is a copy of `src/apps/Odin.Signatures/vectors` in odin-core: 38 files that every
implementation of the format tests itself with. The tests run all of them and count them, so a file that is not
picked up fails the run. When the vectors change in odin-core, copy the folder again.
