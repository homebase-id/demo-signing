import { CheckPanel } from './check/CheckPanel'
import { SignTextPanel } from './sign/SignTextPanel'
import { WithSigner } from './sign/WithSigner'
import { linkTo } from './usePage'

type Props = { identity?: string; onSignInEnded: () => void; onSignOut: () => void }

export function Tools({ identity, onSignInEnded, onSignOut }: Props) {
  return (
    <>
      <section aria-labelledby="sign-heading">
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

      <section aria-labelledby="check-heading">
        <h2 id="check-heading">Check a signed envelope</h2>
        <CheckPanel />
      </section>
    </>
  )
}
