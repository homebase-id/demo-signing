import { useCallback, useEffect, useRef, useState } from 'react'
import { clientFor } from '../auth/auth'
import type { Signer } from '../envelope'
import { isNotRead, maxNote } from '../files/answerFile'
import { maxMessage, type Contract } from '../files/contractFile'
import { contractReader, type SentTo } from '../files/drive'
import { ContractChanged, failureToShow, lookedUpAgain, NotKnown, NotTheDocument } from '../files/refusal'
import { Documents } from '../preview/Documents'
import type { ShownFile } from '../preview/DocumentView'
import { saveFile } from '../preview/saveFile'
import { useViewing } from '../preview/useViewing'
import { ViewFirst } from '../preview/ViewFirst'
import { WithSigner } from '../sign/WithSigner'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Folded } from '../ui/Folded'
import { Icon, Spinner } from '../ui/Icon'
import { Menu, type MenuItem } from '../ui/Menu'
import { Snackbar } from '../ui/Snackbar'
import { TopBar } from '../ui/TopBar'
import { goTo, linkTo } from '../usePage'
import { declineContract, signContract } from './answerContract'
import { AboutContract } from './AboutContract'
import { backToList } from './backToList'
import type { ViewProps } from './ContractView'
import { timeInWords } from './deadline'
import { wholeFile, type OpenedContract, type OpenedFile } from './openContract'
import { cancelContract, remindSigners, sendAgain, signOwnContract } from './organizeContract'
import { rejectedBefore } from './rejectContract'
import { standingOf, type Standing } from './standing'
import { useHold } from './useHold'
import { WhatIsSigned } from './WhatIsSigned'
import { notReadNow, whatOrganizerDid, whereItStands } from './whereItStands'

type Props = Omit<ViewProps, 'contract' | 'checked' | 'onFails' | 'notRejected'> & {
  contract: Contract
  opened: OpenedContract
  opening: boolean // it is opened again, as the reader asked
  notNewest?: string // why it could not be opened when that was last tried: what is shown is how it was before
  onOpenAgain: () => void
  onAnother: (key: string) => void // this document was read, and is not the one the contract names
}
type Done = 'signed' | 'declined' | 'cancelled' | 'reminded' | 'sent again'
type Asking = { is: 'sign'; signer: Signer } | { is: 'decline' | 'cancel' }

const notDone: Record<Done, string> = { signed: 'Not signed', declined: 'Not sent', cancelled: 'Not cancelled', reminded: 'Not reminded', 'sent again': 'Not sent again' }
const alsoSaid: Partial<Record<Done, string>> = { reminded: 'Reminded', 'sent again': 'Sent again' } // what shows nowhere else
const nothing: Standing['may'] = { sign: false, decline: false, remind: false, cancel: false, sendAgain: false }
const notKnownToWhom = 'Done. It is not known whether everybody was sent it: “Send it again” makes sure.'

// The documents, with what is known of the contract beside them, and what the reader may do always in reach
export function ReviewContract({ contract, opened, opening, notNewest, answers, identity, notSentTo, notKnown, onNotKnown, onHold, onChanged, onOpenAgain, onAnother, onSignInEnded, onSignOut, ...more }: Props) {
  const [asking, setAsking] = useState<Asking>()
  const [working, setWorking] = useState<Done>()
  const [written, setWritten] = useState('') // with a decline or a cancel
  const [did, setDid] = useState<{ what: Done; version: string }>()
  const [failed, setFailed] = useState<string>()
  const [downloading, setDownloading] = useState<string>()
  const [said, setSaid] = useState<string>()
  const saidIt = useCallback(() => setSaid(undefined), [])

  const { known } = opened
  const standing = standingOf(known, identity, answers)
  const { youSigned } = standing
  const may = notKnown ? nothing : standing.may
  const justDone =
    did && did.what !== 'reminded' && did.what !== 'sent again' && (did.version === contract.versionTag || did.what === 'cancelled') ? did.what : undefined
  const maySign = may.sign && justDone !== 'signed' && !!opened.envelope
  const mayDecline = may.decline && !justDone
  // While it is asked, a signature can turn out not to be theirs, or a document to be another
  if (asking?.is === 'sign' && !maySign && !working) setAsking(undefined)
  const organizerDid = whatOrganizerDid(known)
  const isKeptNotRead = isNotRead(opened.answer)
  const line = notKnown ? { icon: 'schedule' as const, title: notKnown, text: lookedUpAgain } : opened.notTrusted ? undefined : whereItStands(known, identity, standing, justDone)

  // What is asked about, and what is worked on, stays the version it is
  useHold(!!asking || !!working, contract, onHold)

  // The button that was pressed may be gone after it: the reader goes on at what became of it, unless they went on elsewhere
  const lineShown = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if ((did || notKnown) && document.activeElement === document.body) lineShown.current?.focus()
  }, [did, notKnown])

  const ask = (question: Asking) => {
    setFailed(undefined)
    setSaid(undefined)
    setWritten('')
    setAsking(question)
  }
  // What it could not be done for may be to be seen by now
  const dismiss = () => {
    setAsking(undefined)
    if (failed) onChanged()
  }

  const run = async (what: Done, work: () => Promise<SentTo | void>) => {
    setWorking(what)
    setFailed(undefined)
    setSaid(undefined)
    try {
      const sent = await work()
      setDid({ what, version: contract.versionTag })
      setSaid(sent?.notKnown ? notKnownToWhom : alsoSaid[what])
      onChanged(sent ?? undefined)
      setAsking(undefined)
    } catch (e) {
      noteDocument(e)
      if (e instanceof NotKnown) {
        console.error(e)
        onNotKnown(e.message)
      } else setFailed(failureToShow(notDone[what], identity, e, onSignInEnded))
      // The question stays, with what was written and why it was not done, but for one that is over
      if (e instanceof NotKnown || e instanceof ContractChanged) setAsking(undefined)
      if (e instanceof ContractChanged) onChanged()
    }
    setWorking(undefined)
  }

  const sign = (signer: Signer) =>
    (contract.from === identity ? signOwnContract : signContract)(identity, contract, opened, signer)

  const reader = () => contractReader(clientFor(identity), contract, opened.documents)
  // Whether it failed because a document is not the one the contract names. That is known of it from then on
  const noteDocument = (e: unknown): boolean => {
    if (!(e instanceof NotTheDocument)) return false
    onAnother(e.key)
    return true
  }
  const download = async (file: OpenedFile) => {
    if (downloading !== undefined) return
    const { key, name } = file
    setDownloading(name)
    setFailed(undefined)
    try {
      saveFile(await wholeFile(file, reader()), name)
      view.note(key, { is: 'downloaded' })
    } catch (e) {
      noteDocument(e)
      setFailed(failureToShow(`Could not download ${name}`, identity, e, onSignInEnded))
    }
    setDownloading(undefined)
  }

  // The documents are sent once, and went when it was rejected: a good version that came after it has none
  const areRemoved = !opened.documents && !!rejectedBefore(identity, contract, answers)
  const missing = areRemoved
    ? `It was rejected before, and its documents were removed. Ask ${contract.from} for a new contract.`
    : 'The documents are still on their way. Nobody can sign without them.'
  const documents = opened.files.map(
    (file): ShownFile => ({ key: file.key, name: file.name, size: file.size, isAnother: file.isAnother, missing, read: file.stored && (() => wholeFile(file, reader())) }),
  )
  const view = useViewing(documents)

  const menu: MenuItem[] = [
    ...(may.sendAgain
      ? [{ label: 'Send it again', icon: 'send' as const, onSelect: () => run('sent again', () => sendAgain(identity, contract)) }]
      : []),
    ...(may.cancel && !justDone
      ? [
          { label: 'Cancel and make a new one', icon: 'edit' as const, onSelect: () => goTo(linkTo.replace(contract.fileId)) },
          { label: 'Cancel the contract', icon: 'cancel' as const, danger: true, onSelect: () => ask({ is: 'cancel' }) },
        ]
      : []),
  ]
  const why = failed && (
    <p className="bad" role="alert">
      {failed}
    </p>
  )
  const hasBar = !!line || maySign || mayDecline || may.remind || !!said || (!!failed && !asking)

  return (
    <div className="review">
      <TopBar title={<bdi>{opened.title || 'A contract without a title'}</bdi>} back={backToList}>
        {menu.length > 0 && !working && <Menu label="More" button={<Icon name="moreVert" />} items={menu} />}
        {working === 'sent again' && (
          <span className="icon-button" role="status" aria-label="Sending it again…">
            <Spinner size={24} />
          </span>
        )}
      </TopBar>

      {(opened.notTrusted || organizerDid || contract.cancelled || notNewest || isKeptNotRead) && (
        <div className="review-notices">
          {notNewest && (
            <div className="notice bad" role="alert">
              <Icon name="error" />
              <div>
                <p>{notNewest} This is how it was when it was last opened.</p>
                <Button kind="text" busy={opening} busyLabel="Opening…" onClick={onOpenAgain}>
                  Try again
                </Button>
              </div>
            </div>
          )}
          {opened.notTrusted && (
            <div className="notice bad" role="alert">
              <Icon name="error" />
              <p>
                <strong>Do not trust this contract.</strong> {opened.notTrusted}
              </p>
            </div>
          )}
          {isKeptNotRead && (
            <div className="notice">
              <Icon name="description" />
              <p>{notReadNow}</p>
            </div>
          )}
          {organizerDid && (
            <div className="notice">
              <Icon name="description" />
              <p>
                <strong>{organizerDid}</strong> This is what you signed.
              </p>
            </div>
          )}
          {contract.cancelled && (
            <div className={standing.is === 'cancelled' ? 'notice bad' : 'notice'}>
              <Icon name="cancel" />
              <div>
                {standing.is === 'cancelled' ? (
                  <p>
                    <strong>Cancelled</strong> by {contract.from}, {timeInWords(contract.cancelled.time)}. Nobody can sign it any more.
                    {youSigned && ' You signed it, and your signature stays what it is: cancelling takes none back.'}
                  </p>
                ) : (
                  <p>
                    <strong>{contract.from} says it is cancelled</strong>, {timeInWords(contract.cancelled.time)}. Everybody signed it, and every signature stands.
                  </p>
                )}
                {contract.cancelled.message && (
                  <Folded>
                    <p className="said">{contract.cancelled.message}</p>
                  </Folded>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {documents.length > 0 && (
        <div className="review-document">
          <Documents
            view={view}
            failedInWords={(e) => (noteDocument(e) ? undefined : failureToShow('Could not read this file', identity, e, onSignInEnded))}
            underCard={(file, i) =>
              file.read ? (
                <Button kind="tonal" icon="download" busy={downloading === file.name} busyLabel="Reading…" onClick={() => download(opened.files[i])}>
                  Download
                </Button>
              ) : (
                !areRemoved && (
                  <Button kind="tonal" icon="refresh" busy={opening} busyLabel="Looking…" onClick={onOpenAgain}>
                    Refresh
                  </Button>
                )
              )
            }
          />
        </div>
      )}

      <aside className="review-pane" aria-label="About this contract">
        <AboutContract
          {...more}
          contract={contract}
          opened={opened}
          identity={identity}
          standing={standing}
          areRemoved={areRemoved}
          notSentTo={notSentTo}
          downloading={downloading}
          onDownload={download}
          onSignInEnded={onSignInEnded}
        />
      </aside>

      {hasBar && (
        <div className="review-bar">
          <Snackbar said={said} onGone={saidIt} />
          {/* There all the time, so that a change of it is read out */}
          <div role="status" tabIndex={-1} ref={lineShown} className={line ? 'stands' : 'nothing'}>
            {line && (
              <>
                <Icon name={line.icon} className={line.icon === 'checkCircle' ? 'good' : undefined} />
                <p>
                  <strong>{line.title}</strong>
                  {line.text && <span className="note">{line.text}</span>}
                </p>
              </>
            )}
          </div>
          {!asking && why}
          {maySign && (
            <WithSigner
              identity={identity}
              onSignInEnded={onSignInEnded}
              onSignOut={onSignOut}
              waiting={
                <ViewFirst view={view}>
                  <Button busy busyLabel="Getting your key…">
                    Sign
                  </Button>
                </ViewFirst>
              }
            >
              {(signer) => (
                <ViewFirst view={view}>
                  <Button onClick={() => ask({ is: 'sign', signer })}>Sign</Button>
                </ViewFirst>
              )}
            </WithSigner>
          )}
          {mayDecline && (
            <Button kind="outlined" onClick={() => ask({ is: 'decline' })}>
              Decline
            </Button>
          )}
          {may.remind && !justDone && (
            <Button
              kind={maySign ? 'outlined' : 'tonal'}
              busy={working === 'reminded'}
              busyLabel="Reminding…"
              onClick={() => run('reminded', () => remindSigners(identity, contract, known.signers.filter((signer) => known.signatures?.[signer] === 'another key')))}
            >
              Remind who has not signed
            </Button>
          )}
        </div>
      )}

      {asking?.is === 'sign' && (
        <Dialog
          title="Sign this contract?"
          dismissible={!working}
          onDismiss={dismiss}
          buttons={
            <>
              <Button kind="text" disabled={!!working} onClick={dismiss}>
                Cancel
              </Button>
              <Button
                kind="text"
                busy={!!working}
                busyLabel="Signing…"
                disabled={standing.signatures === 'checking' && !working}
                onClick={() => run('signed', () => sign(asking.signer))}
              >
                Sign
              </Button>
            </>
          }
        >
          <p>
            Sign <strong className="quoted">{opened.title || 'a contract without a title'}</strong> as <strong>{identity}</strong>?
          </p>
          <WhatIsSigned deadline={opened.deadline} signers={known.signers} documents={opened.files.length} />
          <p>
            {opened.files.length === 1 ? 'The document is' : `All ${opened.files.length} documents are`} read and compared with the contract first
            {contract.from === identity ? '.' : `. Your signature goes to ${contract.from}.`}
          </p>
          {why}
        </Dialog>
      )}
      {asking?.is === 'decline' && (
        <Dialog
          title="Decline to sign?"
          form
          dismissible={!working}
          onDismiss={dismiss}
          buttons={
            <>
              <Button kind="text" disabled={!!working} onClick={dismiss}>
                Cancel
              </Button>
              <Button kind="text" danger busy={!!working} busyLabel="Sending…" onClick={() => run('declined', () => declineContract(identity, contract, written))}>
                Decline
              </Button>
            </>
          }
        >
          <p>
            Decline as <strong>{identity}</strong>? You can still sign later.
          </p>
          <div className="field">
            <label htmlFor="note">Why (optional). Only {contract.from} sees this</label>
            <textarea id="note" rows={3} maxLength={maxNote} autoFocus readOnly={!!working} value={written} onChange={(e) => setWritten(e.target.value)} />
          </div>
          {why}
        </Dialog>
      )}
      {asking?.is === 'cancel' && (
        <Dialog
          title="Cancel this contract?"
          form
          dismissible={!working}
          onDismiss={dismiss}
          buttons={
            <>
              <Button kind="text" disabled={!!working} onClick={dismiss}>
                Keep it
              </Button>
              <Button
                kind="text"
                danger
                busy={!!working}
                busyLabel="Cancelling…"
                onClick={() => run('cancelled', () => cancelContract(identity, contract, written))}
              >
                Cancel the contract
              </Button>
            </>
          }
        >
          <p>
            Cancel it as <strong>{identity}</strong>? Nobody can sign it after that. It cannot be undone, and it takes back no signature that was given.
          </p>
          <div className="field">
            <label htmlFor="cancel-message">Message to everybody on it (optional)</label>
            <textarea
              id="cancel-message"
              rows={3}
              maxLength={maxMessage}
              autoFocus
              readOnly={!!working}
              value={written}
              onChange={(e) => setWritten(e.target.value)}
            />
          </div>
          {why}
        </Dialog>
      )}
    </div>
  )
}
