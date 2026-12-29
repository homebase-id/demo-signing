# What it does, in detail

What each screen shows and does, what is checked and when, and what the app does not do. The [README](../README.md) has the short of it,
and [how it is built](how-it-is-built.md) what is stored and signed. The design, with the reasons, is
[odin-core #2426](https://github.com/homebase-id/odin-core/issues/2426).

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
