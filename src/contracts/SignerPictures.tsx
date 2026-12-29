import { Avatar } from '../people/Avatar'
import { useNames } from '../people/people'
import { Icon } from '../ui/Icon'
import type { SignerStanding } from './standing'

const mostShown = 5

const markOf = ({ is }: SignerStanding) => (is === 'signed' ? 'signed' : is === 'declined' || is === 'rejected' || is === 'withdrew' ? is : 'waiting')

const waits: Partial<Record<SignerStanding['is'], string>> = { 'not signed': 'has not signed', 'another key': 'signed with a key they do not publish now' }

// Everybody who signs, small: a tick is on those who have
export function SignerPictures({ signers }: { signers: SignerStanding[] }) {
  const names = useNames()
  return (
    <span className="signer-pictures" aria-hidden="true">
      {signers.slice(0, mostShown).map((one) => {
        const { identity: signer } = one
        const name = names.get(signer)
        const who = name ? `${name}, ${signer}` : signer
        const is = markOf(one)
        return (
          <span key={signer} className={`signer-picture ${is === 'rejected' || is === 'withdrew' ? 'declined' : is}`} title={`${who}: ${is === 'waiting' ? (waits[one.is] ?? 'the signature is not checked') : is}`}>
            <Avatar odinId={signer} size={28} />
            <span className="mark">
              <Icon name={is === 'signed' ? 'check' : is === 'waiting' ? 'dot' : 'close'} size={is === 'waiting' ? 6 : 10} />
            </span>
          </span>
        )
      })}
      {signers.length > mostShown && <span className="more">+{signers.length - mostShown}</span>}
    </span>
  )
}
