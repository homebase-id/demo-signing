import { Avatar } from '../people/Avatar'
import { useNames } from '../people/people'
import { Icon } from '../ui/Icon'
import type { SignerStanding } from './standing'

const mostShown = 5

type Props = {
  signers: SignerStanding[]
  isChecked: boolean // until then nothing is said of anybody
}

const markOf = ({ is }: SignerStanding) => (is === 'signed' ? 'signed' : is === 'declined' || is === 'rejected' ? is : 'waiting')

// Everybody who signs, small: a tick is on those who have
export function SignerPictures({ signers, isChecked }: Props) {
  const names = useNames()
  return (
    <span className="signer-pictures" aria-hidden="true">
      {signers.slice(0, mostShown).map((one) => {
        const { identity: signer } = one
        const name = names.get(signer)
        const who = name ? `${name}, ${signer}` : signer
        if (!isChecked)
          return (
            <span key={signer} className="signer-picture" title={who}>
              <Avatar odinId={signer} size={28} />
            </span>
          )
        const is = markOf(one)
        return (
          <span key={signer} className={`signer-picture ${is === 'rejected' ? 'declined' : is}`} title={`${who}: ${is === 'waiting' ? (one.is === 'not signed' ? 'has not signed' : 'the signature is not checked') : is}`}>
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
