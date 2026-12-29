# Signing demo

A sample app for [Homebase](https://homebase.id): you send a contract to the people who have to sign it, signed with
your identity's signing key, and see the contracts others send you. Signing and checking happen in the browser. A
contract is stored in your identity and in that of everybody who signs it, encrypted in the browser first, in a drive
no identity's server can open.

- **Your contracts:** signed in, the front page lists them: waiting for you, waiting for others, and done. Each shows
  its title, who it is from, the deadline, "overdue" when that is past, and who has signed. The list is read again
  when you come back to the page, and with Refresh.
- **New contract:** give it a title, choose up to five files (500 MB together at most, each with a name of its own),
  say who signs, and add a message and a deadline if you like. "I sign too" is on to begin with. The others are picked
  from your connections; the app then asks whether each can be sent to, and says "ready", "does not have the app",
  "cannot be sent to" or "could not be reached". Only those who are ready can be on a contract, and at most 20 people
  sign one. The app asks "Sign and send as you.example.com?" ("Send" when you do not sign, "Sign and store" when nobody
  else does). The others get a notification that says you ask for their signature, and nothing of the contract. When
  your identity will not send it to somebody, the app names them afterwards.
- **A contract, opened:** the message, the deadline, the files, each with a Download button, and who has signed. Check
  says for each file whether it is what was signed, and of the signatures what is said of a pasted envelope, below.
  A contract is shown as not to be trusted, and why, when its envelope names another organizer than the identity it
  came from, when you were sent it and are not on its list of signers, and when its envelope or a signature in it does
  not hold.
- **Tools, sign a text:** type a text and press Sign. The app asks "Sign this as you.example.com?" and then shows the
  signed envelope as JSON, to copy or download. The text and the key are sent nowhere.
- **Tools, check a signed envelope:** paste one. The app says whether it is intact, what it holds, who signed it, and
  for each signer whether the key in the signature is the one that identity publishes today. Paste the text you were
  given with it too, and the app says whether that is what the envelope holds; the two kinds of line break count as
  the same. This needs no sign-in. To learn a signer's key the app asks that identity's server for its public signing
  key; nothing else leaves the browser. An envelope that is not intact is compared with nothing: nobody signed what it
  holds.

When you sign in, your identity asks you to let the app do these things, and nothing else:

- sign documents as you;
- see who you are connected to, and send files to them;
- read and write a drive of its own, "Signed files", where your contracts are stored;
- have a circle of its own, "Signing demo", that every connection joins. It lets them leave a file in the app's drive
  and nothing else: they read nothing there.

Who connects to you later joins the circle by itself. The connections you had before the install are added by the app,
each time the page loads and you are signed in; when that fails the page goes on, and the console says why. You pick
who signs a contract from your connections; you connect to people elsewhere, in Homebase Chat for example. An identity
that had the app before it asked for all this installs it again.

If the app has not been given your signing key, it says so where you would sign, and links to the app's page in your
owner console.

**The drive is Private.** The app asks for it that way, and as one that requires a hash with every payload. Your
identity's install page says the drive is created as Private, and asks for your password when it needs it to make
the drive's keys. The server stores the files but holds no key that opens them, their names or the envelope: each
file's key is locked with the drive's key, and the app's copy of the drive's key is locked with the app's
zero-knowledge key, which the app gets at the sign-in. After a sign-in the app fetches its locked copy of the
drive's key once and keeps it in this browser, beside the app's key. A page that loads reads who is signed in, and
that key, from the browser's storage without asking your identity; signed in, it then asks your identity for the list
of your contracts and for connections that are not in the app's circle. It asks for the app's copy of your signing key
where you are about to sign. A browser that does not hold a drive key it can use (it was not fetched, or the app was not
given the drive) stores, lists and opens no contracts, and says to sign out and sign in again.

**Sending.** A contract's own key is locked with the key of your drive, and sealed for each of the others with the
public key of their drive of this app, which the app fetches when you pick them. Your identity sends the stored file
on, and never holds a key that opens it. A file that lands in the drive and does not open, or is no contract, is left
out of the list, with a line in the console: anybody you are connected to can leave one there.

## What it does not do

- It does not answer a contract yet. Whoever is asked can read and check it, and cannot sign or decline it here; the
  organizer cannot cancel it or remind anybody.
- It connects you to nobody: signers are picked from the connections you have.
- It does not stream an upload. A file is read, hashed and encrypted a piece at a time, but the encrypted copy of
  all files of one contract is held in memory until it is sent: hence the 500 MB. Reading back for a check goes in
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
| `src/appDefinition.ts` | the app: its id, name, the permissions it asks for, its drive, Private and requiring payload hashes, and its circle |
| `src/auth/installRequest.ts` | what the identity is asked at sign-in: the permissions, the drive, the circle, and the app's zero-knowledge key |
| `src/auth/auth.ts` | `login` sends the browser to the identity; `startUp` reads what the page shows from the browser's storage when it loads, and on `/auth/finalize` first finishes the sign-in: it keeps the token and the app's zero-knowledge key, which opens the app's copy of your signing key, and then fetches the locked keys of the app's drive, once. When those do not come, the sign-in stands and the files part says to sign out and in again |
| `src/auth/useHomebaseAuth.ts` | the sign-in state of the page: it calls `startUp` once, and loads the page again when Back or Forward brings it back, or when it finds the sign-in it shows is no longer kept |
| `src/usePage.ts` | which page is shown: the part of the address behind the #, so Back and a reload work |
| `src/connections` | `enrol.ts` adds the connections from before the install to the app's circle; `signers.ts` lists the connections and asks whether one of them can be sent to |
| `src/contracts` | the screens of the list, a new contract and an opened one, and what they go by: `draft.ts` what can go out, `signAndSend.ts` the envelope and what is stored, `sortContracts.ts` the three parts of the list, `openContract.ts` what is shown of an opened contract and when it is not to be trusted, `deadline.ts` its time |
| `src/sign` | signing a text (`signText.ts`), and `loadSigningKey.ts`, which gets the key for that and for a contract |
| `src/check` | the check of an envelope: `checkEnvelope.ts` works out everything it shows for one, `checkContract.ts` for a contract with its files |
| `src/files` | a contract as a file in the drive, below |
| `src/envelope` | the signed-envelope format, below |

The app's signing key, signing bytes and an identity's public signing key come from `@homebase-id/js-lib`
(`getAppSigningKey`, `signEs384`, `getPublicSigningKey`). They know nothing of envelopes. The keys of the drive
come from js-lib too: `refreshZkDriveKeys` fetches them, js-lib keeps them where the app tells it to
(`setZkKeyStorage`), and `getZkDriveKey` opens one. `axios` is among the dependencies because js-lib needs it; the
app does not use it itself.

Everything with a key (AES, signatures) is done by the browser's Web Crypto. The one exception is hashing a file
a piece at a time, which Web Crypto cannot do: BLAKE3, and the envelope's SHA-256 over a file, come from
[`@noble/hashes`](https://github.com/paulmillr/noble-hashes), pure JavaScript with no dependencies of its own. A
hash has no key to leak.

## A contract in the drive

One contract is one file in the app's drive, of file type 4101 and with a random unique id, the same in everybody's
copy: a payload for each of its files (`file0001` to `file0005`) and one for the signed envelope (`envelope`), all
encrypted with one key the app makes, each with an IV of its own. js-lib locks that key with the drive's key when it
uploads the file, seals it for each recipient, and opens it again when the file is listed or read.

The envelope is of the type `contract`. It holds each file by its name and hash, who has to sign (`Signers`), and in
`AdditionalInfo` the `title`, the `organizer` and, when there is one, the `deadline`: the end of that day where the
organizer is. So every signature covers all of these. What is signed is the files' own bytes.

The uploaded file's content, which is encrypted too, holds what the list needs without reading the envelope: `title`,
`message`, `deadline`, `signers`, `signed`, and the names, sizes and types of the files. Nobody signs it, and an opened
contract goes by its envelope and never by this; only the message is here alone. The identity takes 10 KB of content,
so a title is at most 100 characters and a message 1,000, and the app checks that all of it together fits. The
payloads' descriptors, which the server stores readable, carry none of it.

| | |
|---|---|
| `chosenFiles.ts` | what one contract takes: five files, 500 MB together, no two with one name |
| `encryptPayload.ts` | one pass over a file, a piece at a time: every piece goes into the BLAKE3 of the plain bytes and through AES-CBC (js-lib's `streamEncryptWithCbc`), and the encrypted piece into the BLAKE3 of the stored bytes |
| `payloadHash.ts` | a payload's `hash` as `docs/payload-hashes.md` in odin-core says: `storedHash` over the encrypted bytes, `contentHash` the plain bytes' hash encrypted with the file's key. Its tests pin the server's own test values |
| `contentInPieces.ts` | the envelope's entry for a file: SHA-256 over a nonce and the bytes, fed by the same pass. So each file is hashed twice, once for the server and once for the envelope |
| `contractFile.ts` | what is uploaded (`contractUpload`) and what is read back of it (`contractOf`) |
| `readPayload.ts` | a payload's plain bytes read back in ranges of the stored bytes. js-lib takes the padding off, so the range that reaches the end comes shorter |
| `drive.ts` | the calls to the identity, through js-lib: `uploadFile` with the app's key (`aesKey`), the public key of each recipient's drive (`sealToRecipients`) and payloads handed over as already encrypted (`skipEncryption`, with `iv` and `hash`), `queryBatch`, and `getPayloadBytes` with a range and the file's header as the list gave it, so that js-lib does not fetch the header again for every range. Each call first asks js-lib for the drive's key (`getZkDriveKey`): without one js-lib would send a file's key as for a drive the server can open, list files without their content, and give nothing for a payload |
| `fakeIdentity.ts` | for the tests: an identity's server as far as these calls go, with the drive as a Private one that requires hashes: it lists the drive's locked key in the app's context, takes only a key header locked with the drive's key, checks the hashes it is sent, queues a file for those it is sealed for, takes one from another identity, and gives a payload without a key header |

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
