# How it is built

For who reads the code or builds an app of their own on it: where things are, what lies in the drive, and the format of what is signed.

## Where things are

| | |
|---|---|
| `src/appDefinition.ts` | the app: its id, name, the permissions it asks for, its drive, Private and requiring payload hashes, and its circle |
| `src/auth/installRequest.ts` | what the identity is asked at sign-in: the permissions, the drive, the circle, and the app's zero-knowledge key |
| `src/auth/auth.ts` | `login` sends the browser to the identity; `startUp` reads what the page shows from the browser's storage when it loads, and on `auth/finalize`, below the folder the app is served from, first finishes the sign-in: it keeps the token and the app's zero-knowledge key, which opens the app's copy of your signing key, and then fetches the locked keys of the app's drive, once. When those do not come, the sign-in stands and the files part says to sign out and in again |
| `src/auth/useHomebaseAuth.ts` | the sign-in state of the page: it calls `startUp` once, and loads the page again when Back or Forward brings it back, or when it finds the sign-in it shows is no longer kept |
| `src/once.ts` | asks everybody once, however often it is wanted to know |
| `src/usePage.ts` | which page is shown: the part of the address behind the #, so Back and a reload work; and what asks before a page with something filled in is left |
| `src/App.tsx`, `src/index.css`, `src/App.css` | the shell, and the look: colours, type and spacing are those of Homebase Chat (chat-kmp), light and dark |
| `src/ui` | `Boundary.tsx`, which keeps the rest of the page when a part of it fails, buttons that show they are busy, dialogs, the menu, the search field; `iconPaths.ts` has the Material Icons that are used |
| `src/people` | somebody's name, picture and domain: `people.ts` asks for them, `name.ts` says what is shown of a name, and of any text somebody else wrote |
| `src/preview` | a document in place: `previewKind.ts` says what a file is drawn as, if at all, by its name and its bytes; what may be in one that is shown whole is in `readPdf.ts`, `readPicture.ts` (and `canvas.ts`, how large one a browser draws) and, for a text, a title and a name, `../people/name.ts`; `pagesView.ts` is what pages are shown in, with the zoom, for a PDF (`renderPdf.ts`, each page no larger than a browser paints) and a picture (`renderPicture.ts`), and `renderText.ts` shows a text; `reading.ts` is how far one is read; `viewed.ts` says what counts as viewed, which documents were and what is left before somebody can sign, for a review and a new contract alike (`useViewing.ts`, and `ViewFirst.tsx` for the button); `watchPages.ts` says which pages were in sight; `Documents.tsx` has the tabs |
| `src/Demo.tsx` | the Demo page |
| `src/connections` | `enrol.ts` adds the connections from before the install to the app's circle; `signers.ts` lists the connections and asks whether one of them can be sent to; `PeoplePicker.tsx` is the step that picks them |
| `src/contracts` | the screens of the list, a new contract (`NewContract.tsx`, and `steps.ts` for what each step asks) and an opened one (`ContractView.tsx` opens it, `ReviewContract.tsx` shows it, `AboutContract.tsx` is what stands beside the document), and what they go by: `standing.ts` how a contract stands for the reader, whether it is in effect and what they may do with it, for the list and the opened contract alike, `draft.ts` what can go out, `signAndSend.ts` the envelope and what is stored, `sortContracts.ts` the three parts of the list, `openContract.ts` what an opened contract is, what was checked of it and which check it fails, `checkContracts.ts` checks those in the list and makes the reader's own what is closed, `asItIsNow.ts` reads the contract and the reader's own answers again right before something is done with it, `rejectContract.ts` says which has to go, and rejects and removes it, with its documents by their place, and a document that is what the envelope names, `opening.ts` what stays on the screen when a version of it does not open, `readyToSign.ts` reads and compares its documents before it is signed, and stops at the first that is another, `answerContract.ts` signing and declining by who was asked, and withdrawing, `withdrawal.ts` the envelope of a withdrawal and why one does not hold, `WriteAndDo.tsx` a question with a text to it, `organizeContract.ts` what the organizer does at their identity: sending, signing, closing, cancelling, reminding and replacing, with the one way a contract is changed, and reading the list and taking the answers in, `takeAnswersIn.ts` which answers count, `delivery.ts` whether what was sent arrived, sending it again, and the lines that say so, `inTurn.ts` keeps two readings, or two looks at what arrived, from running at once, `deadline.ts` its time and `timeLeft.ts` how long is left, `whereItStands.ts` the line beside the buttons and the one that says whether it is in effect, `history.ts` what happened to it, `useWhenBack.ts` calls when the reader is back, `search.ts` the search |
| `src/sign` | signing a text (`signText.ts`), `ownKey.ts`, which compares the app's key with the one the identity publishes, and `loadSigningKey.ts`, which gets the key for that and for a contract |
| `src/check` | the check of an envelope: `checkEnvelope.ts` works out everything it shows for one, `checkContract.ts` for a contract with its files |
| `src/files` | a contract as a file in the drive, below |
| `src/envelope` | the signed-envelope format, below |

The app's signing key, signing bytes and an identity's public signing key come from `@homebase-id/js-lib`
(`getAppSigningKey`, `signEs384`, `getPublicSigningKey`). They know nothing of envelopes. The keys of the drive
come from js-lib too: `refreshZkDriveKeys` fetches them, js-lib keeps them where the app tells it to
(`setZkKeyStorage`), and `getZkDriveKey` opens one. `axios` is among the dependencies because js-lib needs it; the
app does not use it itself.

**The preview of a PDF** is that of WebDrop (odin-js, `packages/apps/web-drop-app/src/preview`), which draws with
[`pdfjs-dist`](https://github.com/mozilla/pdf.js), Mozilla's PDF reader. It is loaded only when a PDF is shown. The app
serves its worker, and the decoders, character maps and fonts it asks for, itself, under `pdfjs/` (`vite.config.ts`): so
nothing comes from another server, and a scan or a font that a PDF only names is not a blank page. pdf.js leaves out what it
cannot read and says so in the console only: `readPdf.ts` makes such a page fail. It listens to a method of pdf.js's own for
that, so run its tests after an update of `pdfjs-dist`.

Everything with a key (AES, signatures) is done by the browser's Web Crypto. The one exception is hashing a file
a piece at a time, which Web Crypto cannot do: BLAKE3, and the envelope's SHA-256 over a file, come from
[`@noble/hashes`](https://github.com/paulmillr/noble-hashes), pure JavaScript with no dependencies of its own. A
hash has no key to leak.

## A contract in the drive

One contract is two files in the app's drive. **The contract file,** of file type 4101 and with a random unique id, the
same in everybody's copy, has one payload, the signed envelope (`envelope`). It is the one that changes. **The documents
file,** of file type 4103, has a payload for each document (`file0001` to `file0005`), a unique id of its own and the
contract's unique id as its group id. It says nothing itself, and is uploaded and sent once and never changed. Why two: a
change of a file that was sent sends all of it again to everybody, so with one file every signature, reminder and cancel
would send the documents again.

The payloads of each file are encrypted with one key the app makes for that file, each with an IV of its own. js-lib locks
that key with the drive's key when it uploads the file, seals it for each recipient, and opens it again when the file is
listed or read.

The documents are stored first, then the contract, and the notification goes with the contract. When the documents are
not stored nothing goes out. When the contract is not, the documents are deleted again; a copy of them that is on its way
by then is shown nowhere. When only the answer to the contract was lost, and it is there, it is sent. When that can't be looked up either both stay as they are, until it can. Only who the documents are queued for is sent the contract with them.

**Whether a file arrived** is known in one place, `delivery.ts`, from the transfer history that the identity keeps of each file: for each recipient whether it waits in
the outbox, and the last version of it that their server took. It is asked for the documents and the contract of each of your own, and for your
last answer to each of others and the last withdrawal of yours, four at a time, and not again on this page once everybody has the version there is. For who has not, and for whom it does not wait
any more, whatever the reason was, the app asks for the key of their drive, as it does before anything is sent, and sends the stored file again to them alone: nothing is encrypted or uploaded anew.
When their drive has another key than the file was last sealed to, that is at once. With the same key it is after a minute, ten minutes, an hour, and then once a day: which key that was, when and how
often is kept in this browser until the file has arrived, and goes with the sign-in (`sealedTo.ts`). Whoever can't be sent to is said to
be, and is sent nothing until their drive is there again and lets you write. The documents of a contract that is cancelled are not sent again. When the history can't be read, what was known stays. So who was left out of a reminder, or whose change was given up for one that came after it, gets the
contract as it is too, without a notification. An answer goes again only to who it was sent to: somebody else can send a contract of the same id.

A contract that is opened finds its documents by the group id. Everybody on it knows that id, so only a documents file
that came from the identity the contract came from counts. What ties the two together is the envelope, which holds the
hash of every document. A document's payload goes by its place: the first of the envelope's contents is `file0001`, the second
`file0002`, and there are as many of the one as of the other.

**The documents become the signer's own when they sign.** Who sent a file can change or delete it until the recipient has
written it. So every document is read and compared, then the header of the documents file is written, as it is and naming the
version that was read, and only then is anything signed. When it was another version by then the documents are read and
compared again, once. The contract file is left as it is: it has to take the organizer's next changes.

**The contract file becomes the signer's own when it is closed,** in the same way, as nothing is still to come to it. The app does it
behind the list, at the reading that finds the closure, before anybody is asked for a key. It goes by the key of the file whether that is still to be done: what somebody sent is
sealed, and what the app wrote is locked with the key of the drive. When it fails, or the contract is another version by then, the
next reading does it.

**A contract is final when its envelope carries the closure of its organizer** over the signatures of everybody in `Signers`, and nothing beside the envelope says so.
The closure is the format's own (`NotariusPublicus`). The app takes one, and any other is a broken contract: by somebody else, a second one, one given in a role, one over
too few signatures, over the organizer's with another key than the closure has, or over one in the reader's name with a key that none of the signatures they gave has. It
need not be the last one they gave, which can have come too late. A reader who has no answer of their own, as they installed the app anew since, goes by the key they publish now, as for anybody
else's signature: with that one it is theirs, and else it is not known whether the contract is in effect. It is not rejected for it, and as they have no answer to keep it in, everybody is asked for their keys each time the page is loaded. When the key of everybody was confirmed, the reader's own signed answer says so in `confirmed`, with the `Signature` of the closure it was
confirmed of. Not the contract file, which came from its organizer.

The envelope is of the type `contract`. It holds each file by its name and hash, who has to sign (`Signers`), and in
`AdditionalInfo` the `title`, the `organizer`, the unique id of the contract file (`contractId`), when it takes effect (`takesEffect`, one text for all) and, when there is one, the
`deadline`: the end of that day where the organizer is. So every signature covers all of these, and the signatures on one
contract can't be put in another. What is signed is the files' own bytes.

The uploaded file's content, which is encrypted too, holds what the list needs without reading the envelope: `title`,
`message`, `deadline`, `signers`, `signed` (those whose signature is in the envelope), and `files`: the key, name, size and type of each document. Nobody signs it, and an opened
contract goes by its envelope and never by this. Only here, as the organizer's own word, are the message, `withdrawn` (when each of the
signers last withdrew, by their place in `signers`, `null` for who did not), `replaces` (the
unique id, `id`, and the `title` of the contract it is in place of), `reminded` (when that was last done) and `cancelled`
(its `time` and `message`). The identity takes 10 KB of content, so a title is at most 100 characters and a message 1,000,
and the app checks that all of it together fits, with room for a cancel. The
payloads' descriptors, which the server stores readable, carry none of it.

**An answer** is a file of its own, of file type 4102, sent to the organizer, with the contract's unique id as its group
id. Its content is `answer` (`signed`, `declined`, `withdrawn` or `rejected`), a `note` of at most 1,000 characters when there is
one, for `signed` the `signature` as the envelope format has it and the `message` that lay beside the contract (and `confirmed`, once the key of everybody was, of a contract that is closed), and for `rejected` the `reason`, the contract's `title` and its
`organizer`, as nothing else of the contract stays. The reasons are `not shown` (something is signed with it that the app does not
show), `no contract`, `broken`, `too large`, `another organizer`, `not a signer`, `signature` (one that does not hold, or is by somebody who is not on the list) and `document`; an answer with any
other is no answer. An answer that says `signed` has one payload, `envelope`: the
whole signed envelope as it was at the signing, with every signature that was there and the signer's own, stored as the contract's
is. The signer keeps their copy: that is how their app
knows what they answered, and what they signed, whatever becomes of the contract. The list reads that payload of the reader's own
answers. One that can't be read still says that they signed: only an answer of somebody who did has a payload. The organizer's app goes by the signature and its own
envelope, and does not read it. The signer does not write the contract they were sent, or the organizer's next change of it would be refused.

**A withdrawal** is an answer that says `withdrawn`, and its payload `envelope` is a signed envelope of its own: of the type `withdrawal`,
with one content, named `Envelope`, that is the canonical JSON of the contract's `Envelope`, whoever withdraws as the only one of its
`Signers`, and the `contractId` and `organizer` of the contract in its `AdditionalInfo`. It holds only when it says that and nothing else, for this very
envelope, came from the identity it names, and is signed with the key that one publishes. An organizer's own is in their drive alone.

**Rejecting** goes in this order: it is looked whether the contract is still the version that was checked and was not signed in
another tab, the answer is written, the same is looked at again, and only then its documents and the contract are deleted. When it stops in between, the contract
is there still, and is checked and rejected again with the next reading, without a second answer. An answer that cannot be sent is
kept, and sent when it can be, and the contract goes. As the documents of a contract are sent once, a contract that was rejected has to be made anew to be
signed. A contract is still looked for when an answer to it is stored, so that nothing is signed of one that was removed meanwhile.

**Taking answers in.** Anybody you are connected to can leave a file in the drive, so a signature counts only when it
came from the identity it names, that identity is on the list of signers and has not signed, it is over this envelope
and verifies, and its key is the one the identity publishes. Those that count are put in the envelope, in place of one with
another key when there is one, and the contract
is changed once: `signed` in the content, and the `envelope` payload. It is sent to everybody on it but the organizer, a few
kB for each, whatever the size of the documents. Only when the contract is stored are the answers deleted. The identities of
the signers are asked for their keys at once, so several that do not answer take no longer than one. When another tab or
device changed the contract in between, nothing is deleted and the next reading does it. An answer whose signature is in
the contract already is just deleted.

The signatures and the withdrawals of one person are taken in one after the other, by the `TimeStamp` each is signed with, and as they reached the organizer's identity when that is the same. So the later one
counts, whichever is late on its way: a signature from before their last withdrawal is deleted, and so is a withdrawal from before the signature that is there. It is their own word about their own order, and their app dates
each at least a second after the one before (`asItIsNow.ts`), whatever the clocks of their devices say. An answer that is deleted and changed nothing is told on the contract, with why, until the organizer's page is loaded again. When one of them
can't be read now, those that came after it from the same person wait. A withdrawal takes the signature out of the envelope and notes in `withdrawn` when it was given; it stays, with its note, as a decline does, and goes when that person signs
again: before the answer with the new signature, or the next reading would take that out with it. One that does not hold takes nothing out, and the organizer is told why.
Of a contract that is closed nothing is taken in or out any more: a withdrawal stays, and is told as too late.

**Changing a contract.** Only its organizer does, and in one way: for the signatures taken in and out, its closure, a cancel and a reminder. A
change names the version that was read, and is refused when the contract is another one by then; a cancel and a reminder read it first. When the identity's answer to a change is lost, the contract is read: a change that is there is
made, and when it can't be read either the app doesn't know (above). It keeps the file's key,
and is sealed again for each recipient. The app uploads the envelope at most, and your identity's server sends each
recipient the contract file: the content and the envelope. The documents are never uploaded, sent or touched again. A
cancel, signatures and the closure go to everybody else on the contract, a reminder, with a notification, to those who have not signed.

| | |
|---|---|
| `chosenFiles.ts` | what one contract takes: five files, 500 MB together, no two with one name |
| `encryptPayload.ts` | one pass over a file, a piece at a time: every piece goes into the BLAKE3 of the plain bytes and through AES-CBC (js-lib's `streamEncryptWithCbc`), and the encrypted piece into the BLAKE3 of the stored bytes |
| `payloadHash.ts` | a payload's `hash` as `docs/payload-hashes.md` in odin-core says: `storedHash` over the encrypted bytes, `contentHash` the plain bytes' hash encrypted with the file's key. Its tests pin the server's own test values |
| `contentInPieces.ts` | the envelope's entry for a file: SHA-256 over a nonce and the bytes, fed by the same pass. So each file is hashed twice, once for the server and once for the envelope |
| `ownFile.ts` | what every file of the app's has in common |
| `contractFile.ts` | the contract file: what is uploaded (`contractUpload`), what a change of it sends (`contractChange`) and what is read back of it (`contractOf`) |
| `documentsFile.ts` | the documents file: what is uploaded (`documentsUpload`), and which of the files that name a contract holds its documents (`documentsAmong`) |
| `answerFile.ts` | the same for an answer, what somebody answered last, and what the reader signed |
| `sealedTo.ts` | to which key of a recipient's drive a file was sealed last, when, and how often, so that what is refused is not sent again without end |
| `readPayload.ts` | a payload's plain bytes read back in ranges of the stored bytes, and how long so many plain bytes are once stored. js-lib takes the padding off, so the range that reaches the end comes shorter |
| `drive.ts` | the calls to the identity, through js-lib. `storeContract` stores and sends the two files of a new contract, and takes the first back when the second fails; `findDocuments` finds the documents of one, and `keep` makes a file the reader's own. They use `uploadFile` with the app's key (`aesKey`), the public key of each recipient's drive (`sealToRecipients`) and payloads handed over as already encrypted (`skipEncryption`, with `iv` and `hash`), `queryBatch`, once for the contracts and the answers, and `getPayloadBytes` with a range and the file's header as the list gave it, so that js-lib does not fetch the header again for every range; the address has the time the payload was stored, as the browser keeps what it got under an address for a year. `patchFile` changes a contract, `getTransferHistory` says what became of a file for each it was sent to, `sendStoredFile` sends one again as it is now, and `deleteFile` deletes an answer for good. Each call first asks js-lib for the drive's key (`getZkDriveKey`, once for a whole reading of the list): without one js-lib would send a file's key as for a drive the server can open, list files without their content, and give nothing for a payload |
| `fakeIdentity.ts` | for the tests: an identity's server as far as these calls go, with the drive as a Private one that requires hashes: it lists the drive's locked key in the app's context, takes only a key header locked with the drive's key, checks the hashes it is sent, queues a file for those it is sealed for, and keeps its transfer history; the recipient's server refuses it when it is sent on and sealed to a key that their drive has no more, and only then the sender's asks for the new one; it sends a stored file again, changes a file only from the version it has, takes one from another identity, and a change or a delete of it until it has written it itself, and gives a payload without a key header |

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

**Closing.** `closeEnvelope(signed, signer, getPublicSigningKey)` signs over the envelope and every signature, after both checks: it
closes nothing that is not intact, or with a key that its identity does not publish. From then on nobody signs it, and no signature is
taken out of it (`withoutSignatureOf`). Whether everybody has signed is for the app to ask (`complete`).

**Which check of the keys to copy.** `checkKeysConfirmed`, as above, gives one yes or no for the whole envelope
and the identities it could not confirm. It throws when an identity cannot be asked. This app shows more: a line
for each signature, which still comes when one identity cannot be reached. For that, copy
`src/check/checkEnvelope.ts`.

### The test vectors

`src/envelope/vectors` is a copy of `src/apps/Odin.Signatures/vectors` in odin-core: 38 files that every
implementation of the format tests itself with. The tests run all of them and count them, so a file that is not
picked up fails the run. When the vectors change in odin-core, copy the folder again.
