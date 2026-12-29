import type { ReactNode } from 'react'
import { CheckContract } from '../check/CheckContract'
import { reasonInWords } from '../files/answerFile'
import { sizeInWords } from '../files/chosenFiles'
import type { Contract } from '../files/contractFile'
import { Person, PersonName } from '../people/Person'
import { FileTile } from '../preview/FileTile'
import { IconButton } from '../ui/Button'
import { Folded } from '../ui/Folded'
import { Icon } from '../ui/Icon'
import type { IconName } from '../ui/iconPaths'
import { linkTo } from '../usePage'
import { timeInWords } from './deadline'
import { deliveryInWords, type Delivery } from './delivery'
import { historyOf, type Happened } from './history'
import { isFromTheFuture, type OpenedContract, type OpenedSigner } from './openContract'
import { takesEffect } from './signAndSend'
import type { SignerStanding, Standing } from './standing'
import type { OfTheAnswers } from './takeAnswersIn'
import { timeLeft } from './timeLeft'

type Props = {
  contract: Contract
  opened: OpenedContract
  identity: string
  standing: Standing
  areRemoved?: boolean // its documents, when it was rejected before
  ofTheAnswers?: OfTheAnswers
  deliveries?: Delivery[] // of what the reader sent of it
  replaced?: Contract
  downloading?: string
  onDownload: (file: OpenedContract['files'][number]) => void
  onSignInEnded: () => void
}

export function AboutContract({ contract, opened, identity, standing, areRemoved, ofTheAnswers, deliveries, replaced, downloading, onDownload, onSignInEnded }: Props) {
  const { files, signers, deadline } = opened
  const { overdue } = standing
  const size = sizeInWords(files.reduce((sum, file) => sum + file.size, 0))
  const { closed } = opened.known
  const signedCount = standing.signers.filter((signer) => signer.is === 'signed').length

  return (
    <>
      <div className="about-head">
        <FileTile name={files[0]?.name ?? ''} size={56} />
        <div>
          <h2>
            <bdi>{opened.title || 'A contract without a title'}</bdi>
          </h2>
          {files.length > 0 && (
            <p className="note">
              {files.length === 1 ? '1 document' : `${files.length} documents`}, {size}
            </p>
          )}
        </div>
      </div>

      {deadline && (
        <Part name="Deadline">
          <p className={overdue ? 'fact bad' : 'fact'}>
            <Icon name="event" size={18} />
            {overdue ? 'Overdue' : standing.waits ? timeLeft(deadline) : 'To be signed by'}
            <span className="fact-more">{timeInWords(deadline)}</span>
          </p>
        </Part>
      )}

      {signers.length > 0 && (
        <Part name="Who signs" aside={standing.signatures === 'checking' ? 'Checking…' : `${signedCount} of ${signers.length} signed`}>
          <ul className="plain">
            {standing.signers.map((signer, i) => (
              <SignerRow key={signer.identity} signer={signer} opened={signers[i]} you={signer.identity === identity} cancelled={!!contract.cancelled} waits={standing.waits} />
            ))}
          </ul>
          {/* While the reader can sign, it stands beside the button for that */}
          {!standing.may.sign && <p className="note">{takesEffect}</p>}
          {signedCount > 0 && <p className="note">When each signed is by their own clock.</p>}
          {closed && standing.is === 'in effect' && (
            <p className="note">
              {contract.from} closed it, {signedTime(closed.time, isFromTheFuture(closed.time))}. That, and every signature, was confirmed to be theirs.
            </p>
          )}
          {ofTheAnswers?.unusable.map(({ from, reason, notNow }, i) => (
            <p key={i} className="bad">
              <PersonName odinId={from} /> sent an answer that cannot be used{notNow && ' now, and is tried again later'}: {reason}.
            </p>
          ))}
          {ofTheAnswers?.tooLate?.map(({ from, note }) => (
            <div key={from}>
              <p>
                <PersonName odinId={from} /> withdrew the signature too late: the contract was closed by then, and nothing of it changes.
              </p>
              {note && <p className="said">{note}</p>}
            </div>
          ))}
          {ofTheAnswers?.failed && <p className="bad">{ofTheAnswers.failed}</p>}
          {ofTheAnswers?.unused?.map(({ fileId, from, what, reason }) => (
            <p key={fileId} className="note">
              <PersonName odinId={from} /> sent a {what} that changed nothing, and it is deleted: {reason}.
            </p>
          ))}
          {deliveries?.flatMap(deliveryInWords).map(({ line, isStuck }) => (
            <p key={line} className={isStuck ? 'bad' : 'note'}>
              {line}
            </p>
          ))}
        </Part>
      )}

      {files.length > 0 && (
        <Part name="Documents">
          <ul className="plain">
            {files.map((file, i) => (
              <li key={i} className="file-row">
                <FileTile name={file.name} />
                <span className="file-text">
                  <bdi>{file.name}</bdi>
                  {file.isAnother ? (
                    <span className="bad">what came is not the document the contract names</span>
                  ) : file.stored ? (
                    <span className="note">{sizeInWords(file.size)}</span>
                  ) : (
                    <span className="note">{areRemoved ? 'removed when it was rejected' : 'still on its way'}</span>
                  )}
                </span>
                {file.stored && !file.isAnother && (
                  <IconButton icon="download" label={`Download ${file.name}`} busy={downloading === file.name} onClick={() => onDownload(file)} />
                )}
              </li>
            ))}
          </ul>
        </Part>
      )}

      {/* What nobody signs stands under what is signed */}
      <Part name="Message">
        <Person odinId={contract.from} you={contract.from === identity} />
        {opened.message ? (
          <Folded>
            <p className="said">{opened.message}</p>
          </Folded>
        ) : (
          <p className="note">No message.</p>
        )}
        {contract.replaces && (
          <p className="note">
            In place of{' '}
            {replaced ? (
              <a href={linkTo.contract(replaced)}>
                <bdi>{contract.replaces.title}</bdi>
              </a>
            ) : (
              <bdi>{contract.replaces.title}</bdi>
            )}
          </p>
        )}
      </Part>

      <History happened={historyOf(contract, opened)} alone={signers.length === 1 && signers[0].identity === contract.from} />

      {opened.envelope && (
        <Part name="Check">
          {opened.envelope.Signatures.length ? (
            <CheckContract contract={contract} opened={opened} identity={identity} onSignInEnded={onSignInEnded} />
          ) : (
            <p className="note">Nobody has signed yet, so there is nothing to check.</p>
          )}
        </Part>
      )}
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

const signedTime = (time: string, isWrong?: boolean) => `${timeInWords(time)}${isWrong ? ", a time that can't be right" : ''}`

type SignerProps = { signer: SignerStanding; opened: OpenedSigner; you: boolean; cancelled: boolean; waits: boolean }

function SignerRow({ signer: { identity: signer, is, note, reason }, opened: { signedAt, isTimeWrong }, you, cancelled, waits }: SignerProps) {
  const [icon, className, words] = (
    {
      signed: ['check', 'primary', `Signed ${signedAt && signedTime(signedAt, isTimeWrong)}`],
      declined: ['close', 'bad', 'Declined'],
      withdrew: ['close', 'bad', 'Withdrew the signature'],
      checking: ['dot', 'waiting', 'Checking the signature…'],
      'not checked': ['dot', 'waiting', 'Signed, and could not be checked now'],
      'another key': ['dot', 'waiting', waits ? 'Has to sign again: the signing key has changed' : 'Signed with a key they do not publish now'],
      rejected: ['error', 'bad', `Their app rejected it: ${reason && reasonInWords(reason)}`],
      'signed, not added': ['check', 'primary', cancelled ? 'Signed, not added' : 'Signed, not added yet'],
      'not signed': ['dot', 'waiting', 'Has not signed'],
    } satisfies Record<SignerStanding['is'], [IconName, string, string]>
  )[is]

  return (
    <li className="signer-row">
      <Person odinId={signer} you={you}>
        <span className={className === 'bad' ? 'person-note bad' : 'person-note'}>{words}</span>
      </Person>
      <span className={`state ${className}`}>
        <Icon name={icon} size={icon === 'dot' ? 8 : 18} />
      </span>
      {note && <p className="said">{note}</p>}
    </li>
  )
}

const icons: Record<Happened['what'], IconName> = { sent: 'send', signed: 'edit', 'signed again': 'edit', withdrawn: 'close', closed: 'verified', reminded: 'notifications', cancelled: 'cancel' }

function History({ happened, alone }: { happened: Happened[]; alone: boolean }) {
  if (happened.length === 0) return null
  const words = (what: Happened['what'], who: ReactNode) =>
    ({
      sent: alone ? <>Made by {who}</> : <>Sent by {who}</>,
      signed: <>Signed by {who}</>,
      'signed again': <>Signed again by {who}</>,
      withdrawn: <>Withdrawn by {who}</>,
      closed: <>Closed by {who}</>,
      reminded: <>Last reminded by {who}</>,
      cancelled: <>Cancelled by {who}</>,
    })[what]

  return (
    <Part name="History">
      <ol className="history">
        {happened.map(({ what, who, time, isTimeWrong }, i) => (
          <li key={i}>
            <span className={what === 'cancelled' || what === 'withdrawn' ? 'history-icon bad' : 'history-icon'}>
              <Icon name={icons[what]} size={18} />
            </span>
            <span>
              {words(what, <PersonName odinId={who} />)}
              <time dateTime={time}>{signedTime(time, isTimeWrong)}</time>
            </span>
          </li>
        ))}
      </ol>
    </Part>
  )
}
