# Signing demo

A sample app for [Homebase](https://homebase.id): send a contract to the people who have to sign it, and sign the ones you are sent, each
with their own identity's signing key. There is no service in between. A contract goes from your identity to theirs, encrypted in the browser
first, and no server can open it.

![The list of contracts](docs/images/contracts.png)

![Reviewing a contract before signing it](docs/images/review.png)

## How a contract goes

1. **You make it:** choose the documents, who signs, a message and a deadline, look it over and send it.
2. **Everybody reviews it** in the app, and signs or declines. The signatures come back to you by themselves.
3. **When everybody has signed, you close it.** Then it is in effect, for all or for nobody.

## What it holds to

- **Anything signed must be viewed.** Sign is there once every page of every document was on the screen. What the app can't show whole has to be
  downloaded first, and it says so.
- **What you see is what you sign.** Every document is compared with what is signed before it is shown. A contract that holds something you would not
  see is not shown with a warning: it is rejected and removed, and its sender is told.
- **All or nobody.** A contract takes effect only when everybody on the list has signed and it has been closed. Everybody signs that sentence too. Until
  then anybody may withdraw their signature.
- **What you signed stays yours,** with the documents and every signature, whatever its sender does afterwards.
- **A signature counts by the key its signer publishes,** asked of their own identity. Nobody can sign in your name.
- **The app never says more than it knows.** "In effect", "signed" and "delivered" each stand for something that was checked.

It is a sample, not a product: whether such a signature holds in court is a question for a lawyer, and closing by a neutral notary, which the
[format](https://github.com/homebase-id/odin-core/blob/main/src/apps/Odin.Signatures/SPEC.md) has a place for, is not built yet.

More: [what it does, in detail](docs/what-it-does.md), [how it is built](docs/how-it-is-built.md), and
[the design, with the reasons](https://github.com/homebase-id/odin-core/issues/2426). The page "Demo" in the app shows the format itself: sign a
text, and check a signed envelope somebody gives you.

## Run it

You need Node 22.12 or newer, and a GitHub token that may read packages: the Homebase library this app is built on,
`@homebase-id/js-lib`, is published in GitHub's package registry only. In your own `~/.npmrc`:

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

**This repo's own site** is on GitHub Pages: [`test-and-publish.yml`](.github/workflows/test-and-publish.yml) tests every pull request, and publishes
`main` after every merge.

## Test it

```sh
npm test         # the format (every test vector, and the rules one by one) and the app's own functions
npm run lint
npm run build    # type-check, then build
```
