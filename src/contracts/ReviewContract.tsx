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
import { declineContract, signContract, withdrawSignature } from './answerContract'
import { AboutContract } from './AboutContract'
import { backToList } from './backToList'
import type { ViewProps } from './ContractView'
import { timeInWords } from './deadline'
import { wholeFile, type OpenedContract, type OpenedFile } from './openContract'
import { cancelContract, closeContract, remindSigners, sendAgain, signOwnContract } from './organizeContract'
import { rejectedBefore } from './rejectContract'
import { takesEffect } from './signAndSend'
import { standingOf, type Standing } from './standing'
import { useHold } from './useHold'
import { WhatIsSigned } from './WhatIsSigned'
import { WriteAndDo } from './WriteAndDo'
import { effectInWords, notReadNow, whatOrganizerDid, whereItStands } from './whereItStands'

type Props = Omit<ViewProps, 'contract' | 'checked' | 'onFails' | 'notRejected'> & {
  contract: Contract
  opened: OpenedContract
  opening: boolean // it is opened again, as the reader asked
  notNewest?: string // why it could not be opened when that was last tried: what is shown is how it was before
  onOpenAgain: () => void
  onAnother: (key: string) => void // this document was read, and is not the one the contract names
}
type Done = 'signed' | 'declined' | 'withdrawn' | 'closed' | 'cancelled' | 'reminded' | 'sent again'
type Asking = { is: 'sign' | 'close'; signer: Signer } | { is: 'decline' | 'withdraw' | 'cancel' }

const notDone: Record<Done, string> = { signed: 'Not signed', declined: 'Not sent', withdrawn: 'Not withdrawn', closed: 'Not closed', cancelled: 'Not cancelled', reminded: 'Not reminded', 'sent again': 'Not sent again' }
const alsoSaid: Partial<Record<Done, string>> = { reminded: 'Reminded', 'sent again': 'Sent again' } // what shows nowhere else
const nothing: Standing['may'] = { sign: false, decline: false, withdraw: false, remind: false, close: false, cancel: false, sendAgain: false }
const notKnownToWhom = 'Done. It is not known whether everybody was sent it: “Send it again” makes sure.'

// The documents, with what is known of the contract beside them, and what the reader may do always in reach
export function ReviewContract({ contract, opened, opening, notNewest, answers, identity, notSentTo, notKnown, onNotKnown, onHold, onChanged, onOpenAgain, onAnother, onSignInEnded, onSignOut, ...more }: Props) {
  const [asking, setAsking] = useState<Asking>()
  const [working, setWorking] = useState<Done>()
  const [written, setWritten] = useState('') // with a decline, a withdrawal or a cancel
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
  const mayClose = may.close && justDone !== 'closed'
  // While it is asked, a signature can turn out not to be theirs, or a document to be another
  if (((asking?.is === 'sign' && !maySign) || (asking?.is === 'close' && !mayClose)) && !working) setAsking(undefined)
  const organizerDid = whatOrganizerDid(known)
  const effect = effectInWords(contract.from, identity, standing)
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
    ...(may.withdraw && justDone !== 'withdrawn' ? [{ label: 'Withdraw your signature', icon: 'close' as const, danger: true, onSelect: () => ask({ is: 'withdraw' }) }] : []),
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
  const writing = { written, onWrite: setWritten, busy: !!working, why, onDismiss: dismiss }
  const hasBar = !!line || maySign || mayClose || mayDecline || may.remind || !!said || (!!failed && !asking)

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
                    <strong>Cancelled</strong> by {contract.from}, {timeInWords(contract.cancelled.time)}. Nobody can sign it any more. {effect && `${effect}.`}
                    {youSigned && ' You signed it, and cancelling takes no signature back: you can withdraw yours.'}
                  </p>
                ) : (
                  <p>
                    <strong>{contract.from} says it is cancelled</strong>, {timeInWords(contract.cancelled.time)}. It is closed, and that changes nothing about it.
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
          {maySign && <p className="note">{takesEffect}</p>}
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
          {mayClose && (
            <WithSigner
              identity={identity}
              onSignInEnded={onSignInEnded}
              onSignOut={onSignOut}
              waiting={
                <Button busy busyLabel="Getting your key…">
                  Close the contract
                </Button>
              }
            >
              {(signer) => <Button onClick={() => ask({ is: 'close', signer })}>Close the contract</Button>}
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
      {asking?.is === 'close' && (
        <WriteAndDo
          {...writing}
          title="Close this contract?"
          keep="Cancel"
          button={(busy) => (
            <Button kind="text" busy={busy} busyLabel="Closing…" onClick={() => run('closed', () => closeContract(identity, contract, opened, asking.signer))}>
              Close
            </Button>
          )}
        >
          Close <strong className="quoted">{opened.title || 'a contract without a title'}</strong> as <strong>{identity}</strong>? It takes effect, and nobody can withdraw
          their signature any more. It cannot be undone, and the contract cannot be cancelled or changed after it.
        </WriteAndDo>
      )}
      {asking?.is === 'decline' && (
        <WriteAndDo
          {...writing}
          title="Decline to sign?"
          keep="Cancel"
          label={`Why (optional). Only ${contract.from} sees this`}
          most={maxNote}
          button={(busy) => (
            <Button kind="text" danger busy={busy} busyLabel="Sending…" onClick={() => run('declined', () => declineContract(identity, contract, written))}>
              Decline
            </Button>
          )}
        >
          Decline as <strong>{identity}</strong>? You can still sign later.
        </WriteAndDo>
      )}
      {asking?.is === 'withdraw' && (
        <WriteAndDo
          {...writing}
          title="Withdraw your signature?"
          keep="Cancel"
          label={contract.from === identity ? undefined : `Why (optional). Only ${contract.from} sees this`}
          most={maxNote}
          button={(busy) => (
            <WithSigner
              identity={identity}
              onSignInEnded={onSignInEnded}
              onSignOut={onSignOut}
              waiting={
                <Button kind="text" danger busy busyLabel="Getting your key…">
                  Withdraw
                </Button>
              }
            >
              {(signer) => (
                <Button
                  kind="text"
                  danger
                  busy={busy}
                  busyLabel="Withdrawing…"
                  onClick={() => run('withdrawn', () => withdrawSignature(identity, contract, written, signer))}
                >
                  Withdraw
                </Button>
              )}
            </WithSigner>
          )}
        >
          Withdraw it as <strong>{identity}</strong>? The contract cannot take effect without it. Everybody on it is told that you did, and you can sign again until it is
          closed.
        </WriteAndDo>
      )}
      {asking?.is === 'cancel' && (
        <WriteAndDo
          {...writing}
          title="Cancel this contract?"
          keep="Keep it"
          label="Message to everybody on it (optional)"
          most={maxMessage}
          button={(busy) => (
            <Button kind="text" danger busy={busy} busyLabel="Cancelling…" onClick={() => run('cancelled', () => cancelContract(identity, contract, written))}>
              Cancel the contract
            </Button>
          )}
        >
          Cancel it as <strong>{identity}</strong>? Nobody can sign it after that. It cannot be undone, and it takes back no signature that was given.
        </WriteAndDo>
      )}
    </div>
  )
}
