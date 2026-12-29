import type { ReactNode } from 'react'
import { CheckContract } from '../check/CheckContract'
import type { Answer } from '../files/answerFile'
import { sizeInWords } from '../files/chosenFiles'
import type { Contract } from '../files/contractFile'
import { Person, PersonName } from '../people/Person'
import { FileTile } from '../preview/FileTile'
import { IconButton } from '../ui/Button'
import { Icon } from '../ui/Icon'
import type { IconName } from '../ui/iconPaths'
import { linkTo } from '../usePage'
import { timeInWords } from './deadline'
import { historyOf, type Happened } from './history'
import type { OpenedContract } from './openContract'
import type { OfTheAnswers } from './takeAnswersIn'
import { timeLeft } from './timeLeft'

type Props = {
  contract: Contract
  opened: OpenedContract
  identity: string
  overdue: boolean
  ofTheAnswers?: OfTheAnswers
  notSentTo: string[]
  replaced?: Contract
  answerOf: (signer: string) => Answer | undefined // as far as the reader goes by it
  downloading?: string
  onDownload: (file: OpenedContract['files'][number]) => void
  onSignInEnded: () => void
}

export function AboutContract({ contract, opened, identity, overdue, ofTheAnswers, notSentTo, replaced, answerOf, downloading, onDownload, onSignInEnded }: Props) {
  const { files, signers, deadline } = opened
  const size = sizeInWords(files.reduce((sum, file) => sum + file.size, 0))
  const signedCount = signers.filter((signer) => signer.signedAt).length

  return (
    <>
      <div className="about-head">
        <FileTile file={{ name: files[0]?.name ?? '', type: files[0]?.stored?.type ?? '' }} size={56} />
        <div>
          <h2>
            <bdi>{opened.title ?? 'A contract without a title'}</bdi>
          </h2>
          {files.length > 0 && (
            <p className="note">
              {files.length === 1 ? '1 document' : `${files.length} documents`}, {size}
            </p>
          )}
        </div>
      </div>

      <Part name="Message">
        <Person odinId={contract.from} you={contract.from === identity} />
        {contract.message ? <p className="said">{contract.message}</p> : <p className="note">No message.</p>}
        {contract.replaces && (
          <p className="note">
            In place of{' '}
            {replaced ? (
              <a href={linkTo.contract(replaced.fileId)}>
                <bdi>{contract.replaces.title}</bdi>
              </a>
            ) : (
              <bdi>{contract.replaces.title}</bdi>
            )}
          </p>
        )}
      </Part>

      {deadline && (
        <Part name="Deadline">
          <p className={overdue ? 'fact bad' : 'fact'}>
            <Icon name="event" size={18} />
            {overdue ? 'Overdue' : signedCount < signers.length && !contract.cancelled ? timeLeft(deadline) : 'To be signed by'}
            <span className="fact-more">{timeInWords(deadline)}</span>
          </p>
        </Part>
      )}

      {signers.length > 0 && (
        <Part name="Who signs" aside={`${signedCount} of ${signers.length} signed`}>
          <ul className="plain">
            {signers.map((signer) => (
              <SignerRow key={signer.identity} signer={signer} answer={answerOf(signer.identity)} identity={identity} cancelled={!!contract.cancelled} />
            ))}
          </ul>
          {ofTheAnswers?.unusable.map(({ from, reason, notNow }, i) => (
            <p key={i} className="bad">
              <PersonName odinId={from} /> sent an answer that cannot be used{notNow && ' now, and is tried again later'}: {reason}.
            </p>
          ))}
          {ofTheAnswers?.failed && <p className="bad">{ofTheAnswers.failed}</p>}
          {notSentTo.length > 0 && (
            <p className="bad">The latest change was not sent to {notSentTo.join(', ')}: they see the contract as it was before.</p>
          )}
        </Part>
      )}

      {files.length > 0 && (
        <Part name="Documents">
          <ul className="plain">
            {files.map((file, i) => (
              <li key={i} className="file-row">
                <FileTile file={{ name: file.name, type: file.stored?.type ?? '' }} />
                <span className="file-text">
                  <bdi>{file.name}</bdi>
                  {file.stored ? (
                    <span className="note">{sizeInWords(file.size)}</span>
                  ) : opened.documents ? (
                    <span className="bad">did not come with this contract</span>
                  ) : (
                    <span className="note">still on its way</span>
                  )}
                </span>
                {file.stored && (
                  <IconButton icon="download" label={`Download ${file.name}`} busy={downloading === file.name} onClick={() => onDownload(file)} />
                )}
              </li>
            ))}
          </ul>
        </Part>
      )}

      <History happened={historyOf(contract, opened)} alone={signers.length === 1 && signers[0].identity === contract.from} />

      <Part name="Check">
        {opened.signedByAnyone ? (
          <CheckContract signers={signers.map((signer) => signer.identity)} contract={contract} documents={opened.documents} identity={identity} onSignInEnded={onSignInEnded} />
        ) : (
          <p className="note">Nobody has signed yet, so there is nothing to check.</p>
        )}
      </Part>
    </>
  )
}

const Part = ({ name, aside, children }: { name: string; aside?: string; children: ReactNode }) => (
  <section className="part">
    <h3 className="section-title">
      {name}
      {aside && <span className="note">{aside}</span>}
    </h3>
    {children}
  </section>
)

type SignerProps = { signer: OpenedContract['signers'][number]; answer?: Answer; identity: string; cancelled: boolean }

function SignerRow({ signer: { identity: signer, signedAt }, answer, identity, cancelled }: SignerProps) {
  const [icon, className, words]: [IconName, string, string] = signedAt
    ? ['check', 'primary', `Signed ${timeInWords(signedAt)}`]
    : answer?.answer === 'declined'
      ? ['close', 'bad', 'Declined']
      : answer?.answer === 'signed' && signer === identity
        ? ['check', 'primary', cancelled ? 'Signed, not added' : 'Signed, not added yet']
        : ['dot', 'waiting', 'Has not signed']

  return (
    <li className="signer-row">
      <Person odinId={signer} you={signer === identity}>
        <span className={className === 'bad' ? 'person-note bad' : 'person-note'}>{words}</span>
      </Person>
      <span className={`state ${className}`}>
        <Icon name={icon} size={icon === 'dot' ? 8 : 18} />
      </span>
      {!signedAt && answer?.answer === 'declined' && answer.note && <p className="said">{answer.note}</p>}
    </li>
  )
}

const icons: Record<Happened['what'], IconName> = { sent: 'send', signed: 'edit', reminded: 'notifications', cancelled: 'cancel' }

function History({ happened, alone }: { happened: Happened[]; alone: boolean }) {
  if (happened.length === 0) return null
  const words = (what: Happened['what'], who: ReactNode) =>
    ({
      sent: alone ? <>Made by {who}</> : <>Sent by {who}</>,
      signed: <>Signed by {who}</>,
      reminded: <>Last reminded by {who}</>,
      cancelled: <>Cancelled by {who}</>,
    })[what]

  return (
    <Part name="History">
      <ol className="history">
        {happened.map(({ what, who, time }, i) => (
          <li key={i}>
            <span className={what === 'cancelled' ? 'history-icon bad' : 'history-icon'}>
              <Icon name={icons[what]} size={18} />
            </span>
            <span>
              {words(what, <PersonName odinId={who} />)}
              <time dateTime={time}>{timeInWords(time)}</time>
            </span>
          </li>
        ))}
      </ol>
    </Part>
  )
}
