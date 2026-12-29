import type { Contract } from '../files/contractFile'
import { Avatar } from '../people/Avatar'
import { useNames } from '../people/people'
import { Icon } from '../ui/Icon'

const mostShown = 5

// Everybody who signs, small: a tick is on those who have
export function SignerPictures({ signers, signed, declined }: Pick<Contract, 'signers' | 'signed'> & { declined: string[] }) {
  const names = useNames()
  const mark = (signer: string) => (signed.includes(signer) ? 'signed' : declined.includes(signer) ? 'declined' : 'waiting')
  return (
    <span className="signer-pictures" aria-hidden="true">
      {signers.slice(0, mostShown).map((signer) => {
        const is = mark(signer)
        const name = names.get(signer)
        return (
          <span key={signer} className={`signer-picture ${is}`} title={`${name ? `${name}, ${signer}` : signer}: ${is === 'waiting' ? 'has not signed' : is}`}>
            <Avatar odinId={signer} size={28} />
            <span className="mark">
              <Icon name={is === 'signed' ? 'check' : is === 'declined' ? 'close' : 'dot'} size={is === 'waiting' ? 6 : 10} />
            </span>
          </span>
        )
      })}
      {signers.length > mostShown && <span className="more">+{signers.length - mostShown}</span>}
    </span>
  )
}
