import { CheckPanel } from './check/CheckPanel'
import { SignTextPanel } from './sign/SignTextPanel'
import { WithSigner } from './sign/WithSigner'
import { linkTo } from './usePage'

type Props = { identity?: string; onSignInEnded: () => void; onSignOut: () => void }

// For who wants to see the format that is behind a contract: a signed envelope
export function Demo({ identity, onSignInEnded, onSignOut }: Props) {
  return (
    <div className="page">
      <h1>Demo</h1>
      <p className="note">
        What signs a contract here is a signed envelope: a JSON document that names what is signed and carries the signatures. Make one from a text, or check
        one that somebody gave you.
      </p>
      <section className="card" aria-labelledby="sign-heading">
        <h2 id="sign-heading">Sign a text</h2>
        {identity ? (
          <WithSigner identity={identity} onSignInEnded={onSignInEnded} onSignOut={onSignOut}>
            {(signer) => <SignTextPanel signer={signer} />}
          </WithSigner>
        ) : (
          <p>
            <a href={linkTo.contracts}>Sign in</a> to sign a text.
          </p>
        )}
      </section>

      <section className="card" aria-labelledby="check-heading">
        <h2 id="check-heading">Check a signed envelope</h2>
        <CheckPanel />
      </section>
    </div>
  )
}
