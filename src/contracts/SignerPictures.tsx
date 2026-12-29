import type { Contract } from '../files/contractFile'
import { Avatar } from '../people/Avatar'
import { useNames } from '../people/people'
import { Icon } from '../ui/Icon'

const mostShown = 5

type Props = Pick<Contract, 'signers' | 'signed'> & {
  declined: string[]
  isTheirWord: boolean // who signed is what somebody else says: then it is said of nobody by their picture
}

// Everybody who signs, small: a tick is on those who have
export function SignerPictures({ signers, signed, declined, isTheirWord }: Props) {
  const names = useNames()
  const mark = (signer: string) => (signed.includes(signer) ? 'signed' : declined.includes(signer) ? 'declined' : 'waiting')
  return (
    <span className="signer-pictures" aria-hidden="true">
      {signers.slice(0, mostShown).map((signer) => {
        const name = names.get(signer)
        const who = name ? `${name}, ${signer}` : signer
        if (isTheirWord)
          return (
            <span key={signer} className="signer-picture" title={who}>
              <Avatar odinId={signer} size={28} />
            </span>
          )
        const is = mark(signer)
        return (
          <span key={signer} className={`signer-picture ${is}`} title={`${who}: ${is === 'waiting' ? 'has not signed' : is}`}>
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
