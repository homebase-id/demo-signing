import { useCallback, useEffect, useRef, useState } from 'react'
import { clientFor } from '../auth/auth'
import { EnvelopeRefused, type Signer } from '../envelope'
import { lastAnswerOf, maxNote } from '../files/answerFile'
import { maxMessage, type Contract } from '../files/contractFile'
import { contractReader } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { Documents } from '../preview/Documents'
import type { ShownFile } from '../preview/DocumentView'
import { WithSigner } from '../sign/WithSigner'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { Menu, type MenuItem } from '../ui/Menu'
import { Snackbar } from '../ui/Snackbar'
import { TopBar } from '../ui/TopBar'
import { goTo, linkTo } from '../usePage'
import { declineContract, signContract } from './answerContract'
import { AboutContract } from './AboutContract'
import { backToList } from './backToList'
import type { ViewProps } from './ContractView'
import { timeInWords } from './deadline'
import { wholeFile, type OpenedContract } from './openContract'
import { cancelContract, remindSigners } from './organizeContract'
import { FilesNotAsNamed } from './signOpened'
import { standingOf } from './standing'
import { useHold } from './useHold'
import { whereItStands } from './whereItStands'

type Props = Omit<ViewProps, 'contract'> & {
  contract: Contract
  opened: OpenedContract
  onLookAgain: () => Promise<void> // for documents that are still on their way
}
type Done = 'signed' | 'declined' | 'cancelled' | 'reminded'
type Asking = { is: 'sign'; signer: Signer } | { is: 'decline' | 'cancel' }

const notDone: Record<Done, string> = { signed: 'Not signed', declined: 'Not sent', cancelled: 'Not cancelled', reminded: 'Not reminded' }

// The documents, with what is known of the contract beside them, and what the reader may do always in reach
export function ReviewContract({ contract, opened, answers, identity, notSentTo, onHold, onChanged, onLookAgain, onSignInEnded, onSignOut, ...more }: Props) {
  const [asking, setAsking] = useState<Asking>()
  const [working, setWorking] = useState<Done>()
  const [written, setWritten] = useState('') // with a decline or a cancel
  const [did, setDid] = useState<{ what: Done; version: string }>()
  const [failed, setFailed] = useState<string>()
  const [downloading, setDownloading] = useState<string>()
  const [looking, setLooking] = useState(false)
  const [said, setSaid] = useState<string>()
  const saidIt = useCallback(() => setSaid(undefined), [])

  // What is asked about, and what is worked on, stays the version it is
  useHold(!!asking || !!working, contract, onHold)

  // By its envelope: the words of the list are not signed. But for the cancel, which is the organizer's word beside it
  const known = {
    ...contract,
    deadline: opened.deadline,
    signers: opened.signers.map((signer) => signer.identity),
    signed: opened.signers.filter((signer) => signer.signedAt).map((signer) => signer.identity),
    notTrusted: opened.notTrusted,
    documentsMissing: !opened.documents,
  }
  const standing = standingOf(known, identity, answers)
  const { may, overdue, youSigned } = standing
  const justDone = did && did.what !== 'reminded' && (did.version === contract.versionTag || did.what === 'cancelled') ? did.what : undefined
  const maySign = may.sign && justDone !== 'signed' && !!opened.envelope
  const mayDecline = may.decline && !justDone
  const line = opened.notTrusted ? undefined : whereItStands(known, identity, standing, justDone)

  // The button that was pressed may be gone after it: the reader goes on at what became of it, unless they went on elsewhere
  const lineShown = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (did && document.activeElement === document.body) lineShown.current?.focus()
  }, [did])

  const ask = (question: Asking) => {
    setFailed(undefined)
    setSaid(undefined)
    setWritten('')
    setAsking(question)
  }
  const dismiss = () => setAsking(undefined)

  const run = async (what: Done, work: () => Promise<string[] | void>) => {
    setWorking(what)
    setFailed(undefined)
    setSaid(undefined)
    try {
      const missed = (await work()) ?? []
      setDid({ what, version: contract.versionTag })
      if (what === 'reminded') setSaid('Reminded')
      // Who has signed is not reminded, and may still miss the change before
      onChanged(what === 'reminded' ? [...notSentTo.filter((who) => known.signed.includes(who)), ...missed] : missed)
    } catch (e) {
      const said = failureToShow(notDone[what], identity, e, onSignInEnded)
      // These are written to be shown
      if (said) setFailed(e instanceof FilesNotAsNamed || e instanceof EnvelopeRefused ? `Not signed. ${e.message}` : said)
    }
    setWorking(undefined)
    setAsking(undefined)
  }

  const lookAgain = async () => {
    setLooking(true)
    setFailed(undefined)
    try {
      await onLookAgain()
    } catch (e) {
      setFailed(failureToShow('Could not look for the documents', identity, e, onSignInEnded))
    }
    setLooking(false)
  }

  const reader = () => contractReader(clientFor(identity), contract, opened.documents)
  const download = async ({ name, stored }: OpenedContract['files'][number]) => {
    if (!stored || downloading !== undefined) return
    setDownloading(name)
    setFailed(undefined)
    try {
      const url = URL.createObjectURL(await wholeFile(stored, reader()))
      const link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      // The browser may still be reading it
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (e) {
      setFailed(failureToShow(`Could not download ${name}`, identity, e, onSignInEnded))
    }
    setDownloading(undefined)
  }

  // One of another content is another document, whatever its name: what is shown goes with the envelope that is signed
  const documents = opened.files.map(({ name, size, stored }, i): ShownFile => {
    const { ContentHash: hash, ContentNonce: nonce } = opened.envelope!.Envelope.Contents[i]
    return { key: `${i} ${hash} ${nonce}`, name, size, type: stored?.type ?? '', onItsWay: !opened.documents, read: stored && ((type) => wholeFile(stored, reader(), type)) }
  })

  const menu: MenuItem[] = [
    ...(may.replace ? [{ label: 'Cancel and make a new one', icon: 'edit' as const, onSelect: () => goTo(linkTo.replace(contract.fileId)) }] : []),
    ...(may.cancel ? [{ label: 'Cancel the contract', icon: 'cancel' as const, danger: true, onSelect: () => ask({ is: 'cancel' }) }] : []),
  ]
  const hasBar = !!line || maySign || mayDecline || may.remind || !!failed

  return (
    <div className="review">
      <TopBar title={<bdi>{opened.title ?? 'A contract without a title'}</bdi>} back={backToList}>
        {menu.length > 0 && !working && !justDone && <Menu label="More" button={<Icon name="moreVert" />} items={menu} />}
      </TopBar>

      {(opened.notTrusted || contract.cancelled) && (
        <div className="review-notices">
          {opened.notTrusted && (
            <div className="notice bad" role="alert">
              <Icon name="error" />
              <p>
                <strong>Do not trust this contract.</strong> {opened.notTrusted}
              </p>
            </div>
          )}
          {contract.cancelled && (
            <div className="notice bad">
              <Icon name="cancel" />
              <div>
                <p>
                  <strong>Cancelled</strong> by {contract.from}, {timeInWords(contract.cancelled.time)}. Nobody can sign it any more.
                  {youSigned && ' You signed it, and your signature stays what it is: cancelling takes none back.'}
                </p>
                {contract.cancelled.message && <p className="said">{contract.cancelled.message}</p>}
              </div>
            </div>
          )}
        </div>
      )}

      {documents.length > 0 && (
        <div className="review-document">
          <Documents
            files={documents}
            failedInWords={(e) => failureToShow('Could not read this file', identity, e, onSignInEnded)}
            underCard={(file, i) =>
              file.onItsWay ? (
                <Button kind="tonal" icon="refresh" busy={looking} busyLabel="Looking…" onClick={lookAgain}>
                  Refresh
                </Button>
              ) : (
                file.read && (
                  <Button kind="tonal" icon="download" busy={downloading === file.name} busyLabel="Reading…" onClick={() => download(opened.files[i])}>
                    Download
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
          overdue={overdue}
          notSentTo={notSentTo}
          // Of others only the organizer goes by an answer: it is for nobody else
          answerOf={(signer) => (contract.from === identity || signer === identity ? lastAnswerOf(signer, contract, answers) : undefined)}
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
          {failed && (
            <p className="bad" role="alert">
              {failed}
            </p>
          )}
          {maySign && (
            <WithSigner
              identity={identity}
              onSignInEnded={onSignInEnded}
              onSignOut={onSignOut}
              waiting={
                <Button busy busyLabel="Getting your key…">
                  Sign
                </Button>
              }
            >
              {(signer) => <Button onClick={() => ask({ is: 'sign', signer })}>Sign</Button>}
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
              onClick={() => run('reminded', () => remindSigners(identity, contract))}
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
                onClick={() => run('signed', () => signContract(identity, contract, { ...opened, envelope: opened.envelope! }, asking.signer))}
              >
                Sign
              </Button>
            </>
          }
        >
          <p>
            Sign <strong className="quoted">{opened.title ?? 'a contract without a title'}</strong> as <strong>{identity}</strong>?
          </p>
          <p>
            {opened.files.length === 1 ? 'The document is' : `All ${opened.files.length} documents are`} read and compared with the contract first
            {contract.from === identity ? '.' : `. Your signature goes to ${contract.from}.`}
          </p>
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
        </Dialog>
      )}
    </div>
  )
}
