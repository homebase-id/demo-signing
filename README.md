# Homebase signing demo

**contracts, signed between you. nobody in the middle.**

Selling a boat to a friend, or renting out a room? Send the contract from your [Homebase](https://homebase.id) to theirs. Everyone reads it, signs
it in their own name and keeps it. There's no signing company in between, and nobody else can read it.

**[Try it in your browser](https://homebase-id.github.io/demo-signing/)**

Everyone who signs needs a Homebase of their own, connected to yours, and has to sign in to the app once. You sign in to the app too.

![The list of contracts](docs/images/contracts.png)

![Reading a contract before signing it](docs/images/review.png)

## How it works

1. **You make it.** Choose the documents and who signs, add a message or a deadline, and send it.
2. **Everyone reads it, then signs or declines.** Their answers come back to you by themselves.
3. **You close it when everyone has signed.** From then on it's in effect, for all of you.

## What you can count on

- **You've seen what you sign.** You can't sign until every page has been on your screen. If the app can't show all of a document, it asks you to
  download and read it first.
- **What you see is what you sign.** Every document is checked before it's shown. If something in a contract doesn't add up, the app
  rejects and removes it, and tells whoever sent it.
- **All or nothing.** A contract takes effect only when everyone has signed and it has been closed. Until then, you can take your signature back.
- **It's yours to keep.** What you signed stays in your own Homebase, with the documents and every signature, whatever the sender does later.
- **Signed in your own name.** Each signature is checked against the key its signer publishes at their own address.
- **"Signed" means signed.** The app says "signed", "delivered" or "in effect" only when it has checked.

It's a sample app, made to show what you can build on Homebase. Ask a lawyer whether a signature like this holds where you live.

## Look closer

- [What it does](docs/what-it-does.md), screen by screen, and what is checked when
- [How it is built](docs/how-it-is-built.md)
- [The signature format](https://github.com/homebase-id/odin-core/blob/main/src/apps/Odin.Signatures/SPEC.md), which also leaves room for a notary to close
  a contract (not built yet)
- The page "Demo" in the app, where you can sign a short text, and check one that somebody else signed
- [The design, with the reasons](https://github.com/homebase-id/odin-core/issues/2426)

## Run it yourself

To change the app or build your own on top of it, you need Node 22.12 or newer, and a GitHub token that may read packages. The Homebase library this app is
built on, `@homebase-id/js-lib`, is in GitHub's package registry only. In your own `~/.npmrc`:

```
@homebase-id:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=<a classic token with read:packages>
```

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
for `/auth/finalize` too: that is the address the identity sends the browser back to after a sign-in. For a site in a folder, build with
`npm run build -- --base=/the-folder/`.

**[The live site](https://homebase-id.github.io/demo-signing/)** is on GitHub Pages: [`test-and-publish.yml`](.github/workflows/test-and-publish.yml) tests every pull request, and publishes
`main` after every merge.

## Test it

```sh
npm test         # the format (every test vector, and the rules one by one) and the app's own functions
npm run lint
npm run build    # type-check, then build
```

## License

Free and open source, under the [Homebase.id License](LICENSE): the GNU Affero General Public License v3 ([LICENSE-GPL](LICENSE-GPL)), the same as
the rest of Homebase.
