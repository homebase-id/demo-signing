# Signing demo

A sample app for [Homebase](https://homebase.id): you send a contract to the people who have to sign it, signed with
your identity's signing key, and sign or decline the contracts others send you. Signing and checking happen in the browser. A
contract is stored in your identity and in that of everybody who signs it, encrypted in the browser first, in a drive
no identity's server can open.

- **Contracts:** signed in, the front page lists them. "Waiting for you" is on top, a card for each with its title, who
  asks, how long is left, who has signed, and "Review and sign", or "Review and close" for one of your own that everybody has signed. Below it are those that wait for others, with who has
  signed, who withdrew and, on your own, who declined or whose app rejected it, and those that are done: in effect, cancelled,
  rejected, or removed or changed by their organizer after you signed. Each says whether it is in effect: “Not in effect: 2 of 3 signed”, or who has to close it. A search goes over titles and people. The list is read again when you come back to the page, or to the network, and with the button beside the heading.
  A contract whose key does not open in this browser is listed as one that it can't open, with “Sign out and in again”: it is neither
  rejected nor said to be removed. The address of a contract holds its organizer and its unique id, so a page that is open, or a bookmark,
  goes on showing what you signed after its organizer removed it.
- **Review and sign:** the document is shown in place, with tabs when there are more. Beside it, or under it on a phone,
  are the deadline, who signs and whether each has, and the documents to download, all of which is signed, and under them what
  is not: the message, the history and a check. Sign and Decline are always in reach. A PDF, a PNG or JPEG picture and a text
  are shown; anything else, and a file over 50 MB, is a card with a Download button. The documents travel on their own: when the contract is there before
  them, it says that they are still on their way, with a Refresh button, and nobody can sign it yet. They are looked for
  again each time you come back to the page too.
- **Anything signed must be viewed.** Sign is there once every page of every PDF, and every picture and text, was in sight in all
  its height, painted and at a size that can be read. In sight is a matter of a sixth to a third of a second for each part of
  a page, so whoever scrolls through a document as they read it does nothing special; a part somebody jumps over stays to be
  viewed. A size that can be read is half a pixel for each of a PDF's points, which an A4 page has at the width of a phone, and
  for a picture a seventh of its own pixels, counted in those of the screen, at which a page that a phone took a photo of still
  reads. It has to be there at the width of the screen, so that nobody has to scroll sideways to have seen all: a page counts only while it is no wider than what it is shown in, and one on its side
  may need a phone that is turned. A document that cannot be shown whole counts when it
  was downloaded, and the app says why, and that it has to be read elsewhere. Until then the button says what is left, "View 4
  more pages to sign" for the document on the screen and then "View 2 more documents to sign", and goes to the first part that
  was not seen, or to the next document; the tab of each document that was viewed has a tick. A signature
  that is added while the contract is open changes nothing of this, and another envelope starts it over. It is a help against
  signing unseen, and no proof that somebody read: it is kept while the contract is open, and nothing of it is stored or sent.
  Declining needs none of it.
- **What a document is drawn as** goes by the ending of its name, which is signed, and by its first bytes. The two have to
  agree: `.pdf`, `.png`, `.jpg` and `.jpeg`, and `.txt`, `.md` and `.csv` as the text they are. The type the sender states is not
  signed and not looked at. **It is shown whole only when it holds nothing but what is known to be shown here,** and is else to be
  downloaded, with why:
  - **a PDF** of 100 pages at most, each of which can be read in all its parts, with links, and with form fields that are on the
    screen and in print. Not one with notes, drawings, or hidden fields on its pages, files attached inside, scripts, a form of
    the kind only some programs show (XFA), or layers that are switched off, on the screen or in print, or a part that hides itself;
  - **a PNG or JPEG picture** that is one still picture: nothing that moves, and nothing after its end. So a phone's photo that
    carries a film or a second picture behind the first is to be downloaded. So is a PNG with a pixel that is see-through, as it reads
    differently on another background: one that may have some is drawn once to find out, up to the 16 million pixels a browser draws;
  - **a text** in UTF-8 of 2 MB at most, of letters, marks, numbers, punctuation, symbols, spaces, tabs and line breaks. No
    character that cannot be seen or that turns the text, but for a joiner or a variation selector where a script or an emoji is
    written with one.

  Any other type, and a file over 50 MB, is to be downloaded too. **The title and the names of the documents** go by the same rule
  as a text, without the tabs and line breaks: New contract says which one holds something else, and an envelope with one is rejected.
- **A contract that fails a check is rejected.** When something that a contract from somebody else says of itself does not hold
  (see "What is checked, and when"), it is not shown with a warning: the app writes an answer that says that it was rejected and
  by which check, sends that to its organizer without a notification, and deletes the contract and its documents from your drive.
  One line of it stays under Done, with who it was from and why, until you take that away; sent again, the contract is rejected
  again without a second line. When it could not be done, because your identity was not reached, the line says "Is being rejected",
  the page of the contract has "Try again", and the next reading of the list does it too. A good version that comes after a
  rejection is listed again, and says that its documents were removed and to ask for a new contract. The organizer sees whose app
  rejected it, and why, on the contract and in the list. The reason
  is one from a fixed list, and no text of anybody's. Nothing is removed on a check that could not be made: a server that is not
  reached, or documents that are on their way, are waited for. And **a contract you signed is never removed**. Your own
  contracts are never rejected either.
- **What you signed stays yours,** whatever its organizer makes of it later. When they take the contract away or change it, the
  app shows what you signed, with its documents and every signature that was there and yours, each checked as always, and says
  "frodo.dotyou.cloud removed this contract. This is what you signed.", or that they "changed this contract after you signed it".
  It is under Done then, and can't be signed or declined.
- **Nobody is bound by a signature while another can still say no.** Every contract says so itself, and everybody signs it with the rest:
  “This contract takes effect only when everyone on the list has signed and it has been closed. Until then, anyone may withdraw their
  signature.” It stands beside Sign and in the question before it, and a contract without it, or with other words, is rejected.
- **Withdrawing:** whoever signed can take their signature back until the contract is closed, also after the deadline and when everybody
  has signed: “Withdraw your signature” in the menu at the top. The app asks once, and what you write with it goes to the
  organizer only. A withdrawal is signed, so you can prove it and nobody can make one up for you, and it stays among your
  files. The organizer's app checks it as it does a signature, takes yours out of the contract and sends that to everybody,
  who read that you withdrew, without the note. You can sign again while the contract is open: of a signature and a withdrawal the later one counts, by when
  you signed each. The app dates what you do at least a second after what you did before, also when the clock of this device is behind that of another of yours.
  An organizer who signed withdraws in the same way.
- **Closing:** when everybody has signed, and each signature is known to be theirs, the contract waits for its organizer: “Everyone has
  signed. Close the contract”. It is a button and a question, and never happens by itself. The app looks once more at what came: a withdrawal
  that is there comes first, and then the contract is not closed; nor is it when somebody's answer does not open in this browser, as that may be one, when somebody has another signing key by now, who signs
  again first, or can't be asked for it, or when somebody on it can't be sent to at that moment, who would go on thinking that they can withdraw. The organizer signs over the envelope and every signature. That makes it “In effect: signed by everyone, closed by
  frodo.dotyou.cloud on 29 Dec”, and nothing else does. It can't be withdrawn from, cancelled or changed after that, and becomes
  the own one of everybody on it, so that its organizer can't remove it either. A withdrawal that comes later is kept and shown to the organizer as
  too late. A contract that you alone sign is closed as you store it, and “Sign and store” says so.
- **Signing and declining:** the app asks "Sign … as you.example.com?", with the number of documents, the
  deadline and everybody who signs, then reads every file and compares it with the
  envelope; when one is not what the envelope holds, nothing is signed. The documents become your own then, so that nobody
  can change them or take them away after it. Your answer goes to the organizer only, with a
  notification that says that you answered and not what. A decline can say why, and you can still sign after it. An answer
  your identity will not send is not kept. One that is there although your identity's answer to it was lost is sent.
- **Check** says for each file whether it is the one that was signed, and for each signer whether the signature is
  theirs. What the envelope says of itself, and the envelope to copy or download, are under Details.
- **When somebody signed** is by their own clock, as only a notary's time is one to rely on. A time before the contract was made, or
  in the future, by more than the five minutes clocks may differ, is said to be one that can't be right.
- **History:** when it was sent, who signed when, who withdrew and signed again, when it was closed, when it was last reminded, and when it was cancelled. It is read from
  the contract; nothing is stored for it.
- **New contract**, in four steps. Documents: a title and up to five files, 500 MB together at most, each with a name of
  its own. People: "You sign it too" is on to begin with; the others are picked from your connections, with a search. The
  app asks at once whether somebody can be sent to; who does not have the app, or cannot be sent to, is not picked, and
  the list says why. At most 20 people sign one. Message and deadline: both may be left out. Look it over: the documents
  as the others will see them, everybody with name and domain, the deadline and the message. When you sign it too, every
  document has to be viewed here first, as above. Then the app asks "Sign and
  send … as you.example.com?" ("Send" when you do not sign, "Sign and store" when nobody else does). The others get a
  notification that says you ask for their signature, and nothing of the contract. Back goes a step back, the browser's Back too, and leaving with something
  filled in asks "Discard changes?".
- **The organizer's side:** each time the list is read, the app adds the signatures that came to the contract and sends
  it to everybody on it. A decline, and an answer that cannot be used, with the reason, are shown on the contract, to
  the organizer only.
- **Sent means arrived.** Your identity's answer to a contract, a change of it or an answer says only that it waits to be sent. So the app looks what
  became of it, each time the list is read, and while something is on its way also after 5, 15 and 45 seconds and then every two minutes, until it is there at the version it has now. A server that refuses it because
  its drive has another key by now, as somebody installed the app anew, is sent it again with the new key, by itself: the documents before the contract, and with
  the notification it had. Until then the contract says "On its way to sam.dotyou.cloud", "Your signature is on its way to
  frodo.dotyou.cloud", or that it was not delivered, and why: "Not delivered to sam.dotyou.cloud: they do not have the app any more". The line beside the buttons and
  the list say the same of your own answer: that its organizer is told, or that your signature is added when they open the app, only when it is there. Of your own contracts the list says only what did not arrive.
  There is no line when everything arrived.
- **Reminding:** while your contract waits for others, "Remind who has not signed" sends it to them again, with a
  notification that you still wait for their signature. Who declined is reminded too, as they can still sign.
- **Cancelling**, in the menu at the top of your contract, until it is closed, with a message if you like.
  Everybody on it gets the change, and nobody can sign it after that; a signature that arrives later is not taken in.
  Cancelling takes back no signature, and the contract says so to whoever signed, who can withdraw theirs. One that is closed stays in effect, whatever its organizer says beside it.
- **Cancel and make a new one**, in the same menu: opens New contract with the title, the signers, the message and the
  deadline of the old one; the files are chosen again. The new contract says which one it is in place of. It is sent
  first, and the old one is cancelled only when it waits to be sent to at least one of the others. When the cancel fails, both stand,
  and the app says why.
- **Demo, sign a text:** for who wants to see the format. Type a text and press Sign. The app asks "Sign this as
  you.example.com?" and then shows the signed envelope as JSON, to copy or download. The text and the key are sent
  nowhere.
- **Demo, check a signed envelope:** paste one. The app says whether it is intact, what it holds, who signed it, and
  for each signer whether the key in the signature is the one that identity publishes today. Paste the text you were
  given with it too, and the app says whether that is what the envelope holds; the two kinds of line break count as
  the same. This needs no sign-in. To learn a signer's key the app asks that identity's server for its public signing
  key; nothing else leaves the browser. An envelope that is not intact is compared with nothing: nobody signed what it
  holds.

**What is checked, and when.** A contract comes from somebody else, so the app says and shows no more of it than it has
checked, and what you sign is what you were shown.

- **As the list is read,** behind the list that is on the screen by then: every contract of somebody else's, but for its
  documents. Until that is done the list has its title and "Checking…", and nothing of a deadline or who signed; then the count and the ticks are of the
  signatures that were checked, and the title and the deadline are those that are signed. Each version is checked once while the page is loaded, four envelopes at a time; what could not be
  checked is tried again with the next reading, also when the contract is open. A contract whose file cannot be read, or holds more
  than the app lets anybody send, fails too. For your own
  contracts the list goes by what the app wrote itself until they are checked too: whose signing key has changed, and whether one is closed, is in the envelope and with the signers.
- **What is checked,** then and when a contract is opened, is first the contract by itself: that its envelope holds nothing the app does not show (another type, a
  member of `AdditionalInfo` but the title, the organizer, the deadline, the id of the contract and when it takes effect, one of these that is no text or no time, other words for the last, a
  signature that is given in a role), that its organizer is who sent it and you are one of its signers, that it belongs to
  this contract and to no other, that no two of its documents have one name, that each signature is over this envelope and verifies, and, when it is
  closed, that it is so once, by its organizer, over the signature of everybody, with your own as you gave it. An envelope of more than 20 signers or 5 documents, or with longer texts than the app lets anybody
  write, is not drawn at all, and one over 100 kB is not read. When one of these fails the contract is rejected.
- **Then whose the signatures are:** the identity of everybody who signed is asked for the key it publishes, once with each reading. A
  tick comes with its answer. When an identity cannot be asked now, or publishes no key, that is said, and neither that everyone signed
  nor "You signed": it is asked again with the next reading.
- **A signature counts only with the key its signer publishes now.** Who gets a new signing key on the
  way has to sign again: the contract says so of them, counts without them and waits for them, and nothing else about it changes. So
  does one that somebody made up in the name of another, as nobody can tell the two apart. The signer reads "Your signing key has
  changed, so your signature no longer counts", and signs again; their new signature takes the place of the other one.
- **A contract that is closed is your own at once,** whatever the keys are: it is over the signature of everybody, and nothing is still to come to it. Whether it is in effect is
  another thing: everybody who signed, and its organizer for the closure, is asked for the
  key they publish. When each is theirs it is in effect, your answer keeps that, nobody is asked for a key again, and one that changes later changes nothing about it.
  Until then it waits for others, and says why: “Not known to be in effect: merry.dotyou.cloud could not be asked for their key”, or “the signature of merry.dotyou.cloud is
  with a key they do not publish now”. It is looked at again with each reading, and nothing is removed. So an organizer gains nothing by closing over a signature that they made up; and who has a new
  key before you first saw it closed leaves it open for you whether it is in effect: that is for you to ask each other.
- **When a contract is opened:** that as many documents came as the envelope names, each of the length it has there.
- **When a document is shown or downloaded:** that it is the one the envelope names, by its hash. One that is not is neither shown nor saved, and the contract is rejected then: the list does not read documents.
- **When you sign,** also as the organizer: that the key this app holds is still the one your identity publishes, every document
  again, read for it, and right before the signature is made the contract itself, and what you answered. When it was cancelled or
  changed in the meantime, is gone, or you signed it in another tab, nothing is signed, the app says which, and shows it as it is now.
- **After you signed,** what is there is compared with what you signed, which your answer keeps. When it has another envelope,
  fails a check, or misses the signature of somebody else who had signed and is not said to have withdrawn, the app shows what you signed, with the message you were
  told then, and says so. So it does with one that is closed in any other way than above. It can't be signed anew: a change of it is a new contract. When what you kept can't be read now, that one
  contract says "You signed this. What you kept of it can't be read now", and is never rejected.
- **The check** in the contract compares every document and asks for every key anew, but for a contract that is known to be in effect, and says what came of it for each.

What others wrote (a title, a message, the name of a file or a person) is shown and saved without the characters that
cannot be seen or turn the text around them, so that no file ends in another type than it seems to.

**Names and pictures** come from each person's own identity (`/pub/profile` and `/pub/image`), without a sign-in, and are
asked for once a page load, when that person is on the screen. A name is what somebody calls themselves, so their domain
always stands with it, and what is asked before signing names the domain only. A name that holds another domain than their own
is not shown at all.

**A document comes from somebody else,** so it is only ever drawn: a PDF by pdf.js on a canvas, a picture as an `<img>`,
a text as text, and only as what its name says it is. No page or SVG is shown, no script in a PDF runs, and no document of a contract is read before it is opened.

When you sign in, your identity asks you to let the app do these things, and nothing else:

- sign documents as you;
- see who you are connected to, and send files to them;
- read and write a drive of its own, "Contracts", where your contracts are stored;
- have a circle of its own, "Signing demo", that every connection joins. It lets them leave a file in the app's drive
  and nothing else: they read nothing there.

Who connects to you later joins the circle by itself. The connections you had before the install are added by the app,
once after each sign-in; when that fails the page goes on, the console says why, and the next page load tries again. Whoever
you take out of the circle in your owner console stays out until you sign in anew: then they are added again, as your identity
keeps no memory of who was taken out. You pick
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
of your contracts, checks those of others, for which it asks the identities that signed them for their keys, and, the first time after a sign-in, for connections that are not in the app's circle. It asks for the app's copy of your signing key
where you are about to sign. A browser that does not hold a drive key it can use (it was not fetched, or the app was not
given the drive) stores, lists and opens no contracts, and says to sign out and sign in again.

**Sending.** A contract is two files, its documents and the contract itself, each with a key of its own. Each key is
locked with the key of your drive, and sealed for each of the others with the public key of their drive of this app, which
the app fetches when you pick them. Your identity sends the stored files on, and never holds a key that opens them. A file
that lands in the drive and is no contract at all, as it has no unique id or is from nobody, is left
out of the list, with a line in the console: anybody you are connected to can leave one there.

**When a connection drops** while something is signed, declined, withdrawn, closed, sent, cancelled or reminded, its answer is lost, and the app looks up
whether it was done. When that fails too it says "It isn't known whether it was signed. It is looked up again when you are back", and
offers no button for it until a reading has said: so nothing is done twice.

## What it does not do

- **It does not prove what came first, a withdrawal or the closing.** Both times are by their makers' own clocks. An organizer who closes a contract
  can pass over a withdrawal and say that it came later: the app of an honest one doesn't, and nobody can see the difference. Whoever withdrew has the signed
  withdrawal, and no proof that it was first. Only a neutral notary could settle that, and the format has the place for one.
- **A clock that is far ahead shows.** The format takes no closing dated more than five minutes before a signature. So when somebody signed by a clock that was a
  day ahead, the closing is dated a day ahead too, and the app says that this time can't be right.
- Nothing happens while the organizer's app is closed: a signature is added to the contract when they next open it, or
  come back to it. Those on the contract get no notification of that, or of a cancel; only a reminder has one.
- What you sent is sent again only while your app is open. And what somebody had already is not: who installs the app anew has nothing
  of before any more, gets a contract with the next change of it, and sees its documents as still on their way. Make a new one in its place.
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
