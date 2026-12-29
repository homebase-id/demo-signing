import { useCallback, useEffect, useRef, useState } from 'react'
import { PeoplePicker, type Refused } from '../connections/PeoplePicker'
import type { Signer } from '../envelope'
import type { Contract } from '../files/contractFile'
import { failureToShow, lookedUpAgain, NotKnown } from '../files/refusal'
import { Person } from '../people/Person'
import { chosenDocument } from '../preview/chosenDocument'
import { useViewing } from '../preview/useViewing'
import { ViewFirst } from '../preview/ViewFirst'
import { WithSigner } from '../sign/WithSigner'
import { Boundary } from '../ui/Boundary'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { TopBar } from '../ui/TopBar'
import { goTo, linkTo, useLeaveGuard } from '../usePage'
import { DocumentsStep } from './DocumentsStep'
import { draftInPlaceOf, whatIsDone, type Draft } from './draft'
import { LookItOver } from './LookItOver'
import { MessageStep } from './MessageStep'
import { lookUpSent, type Sent, type ToSend } from './organizeContract'
import { SendContract } from './SendContract'
import { isFilledIn, nameOfStep, nothingYet, stepAfter, stepBefore, steps, whyNotOn, type Step } from './steps'
import { useWhenBack } from './useWhenBack'

// What became of it; and of the one it replaces, why that is not cancelled, in a line for the person
export type OnSent = (sent: Sent, notCancelled?: string) => void

type Props = {
  identity: string
  replaced?: Contract // the one that is cancelled when the new one is sent
  onSignInEnded: () => void
  onSignOut: () => void
  onSent: OnSent
}

// One step after the other, as Chat makes a group; the last one shows the whole before it goes
export function NewContract({ identity, replaced, onSignInEnded, onSignOut, onSent }: Props) {
  const [atFirst] = useState(() => (replaced ? draftInPlaceOf(replaced, identity) : nothingYet))
  const [expected] = useState<ReadonlySet<string>>(() => new Set(atFirst.picked.map((one) => one.odinId)))
  const [written, setWritten] = useState<Omit<Draft, 'picked'>>(atFirst)
  const [picked, setPicked] = useState(atFirst.picked)
  const [refused, setRefused] = useState<Refused>({})
  const [cancelMessage, setCancelMessage] = useState('')
  const [step, setStep] = useState<Step>('documents')
  const [leavingFor, setLeavingFor] = useState<string>()
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState<string>()
  const [notKnown, setNotKnown] = useState<{ toSend: ToSend; failed: NotKnown }>() // whether this one was sent

  const draft = { ...written, picked }
  const view = useViewing(written.files.map(chosenDocument))
  const filledIn = isFilledIn(draft, atFirst) || !!cancelMessage
  const before = stepBefore(step)
  const next = stepAfter(step)
  const problem = notKnown ? `${notKnown.failed.message} ${lookedUpAgain}` : whyNotOn(step, draft, identity)

  const change = useCallback((some: Partial<typeof written>) => setWritten((now) => ({ ...now, ...some })), [])
  const goOnAt = (to: Step) => {
    setFailed(undefined)
    setStep(to)
  }

  // Back goes a step back, the browser's too, and from the first step out of here
  const leave = (wanted: string) => {
    if (sending) return false
    if (before) goOnAt(before)
    else if (filledIn) setLeavingFor(wanted)
    else return true
    return false
  }
  useLeaveGuard(sending || filledIn || !!before, leave)

  const tell = (sent: Sent) => {
    const { title, failed: why } = sent.replaced ?? {}
    if (why instanceof NotKnown) return onSent(sent, `It isn't known whether the contract it replaces, ${title}, was cancelled.`)
    onSent(sent, why === undefined ? undefined : failureToShow(`The contract it replaces, ${title}, is not cancelled`, identity, why, onSignInEnded))
  }
  // Until then it is not sent again: that would be a second one
  const isLookedUp = useRef(false)
  useWhenBack(() => {
    if (!notKnown || isLookedUp.current) return
    isLookedUp.current = true
    lookUpSent(identity, notKnown.toSend, notKnown.failed.contractId)
      .then((sent) => {
        if (sent) return tell(sent)
        setNotKnown(undefined)
        setFailed('Not sent. It did not reach your identity.')
      })
      .catch((e) => void failureToShow('', identity, e, onSignInEnded))
      .finally(() => (isLookedUp.current = false))
  })

  // Another step took away what had the focus
  const heading = useRef<HTMLHeadingElement>(null)
  const lastStep = useRef(step)
  useEffect(() => {
    if (lastStep.current === step) return
    lastStep.current = step
    window.scrollTo(0, 0)
    heading.current?.focus()
  }, [step])

  const send = (signer?: Signer) => (
    <SendContract
      draft={draft}
      organizer={identity}
      signer={signer}
      replacing={replaced && { contract: replaced, message: cancelMessage }}
      problem={problem}
      onSending={setSending}
      onSent={tell}
      onNotKnown={(toSend, failed) => setNotKnown({ toSend, failed })}
      onFailed={setFailed}
      onSignInEnded={onSignInEnded}
    />
  )

  return (
    <div className="new-contract">
      <TopBar
        title="New contract"
        under={`Step ${steps.indexOf(step) + 1} of ${steps.length}`}
        back={{ label: before ? 'Back a step' : 'Back to your contracts', disabled: sending, onClick: () => leave(linkTo.contracts) && goTo(linkTo.contracts) }}
      />

      <div className="page step" key={step}>
        <h2 ref={heading} tabIndex={-1}>
          {nameOfStep[step]}
        </h2>
        {/* What is written is kept here, whatever becomes of a step that shows it */}
        <Boundary of={step}>
          {step === 'documents' && (
            <>
              {replaced && (
                <p className="note">
                  In place of <bdi className="who">{replaced.title}</bdi>, which is cancelled once this one is sent. Choose the documents again.
                </p>
              )}
              <DocumentsStep title={written.title} files={written.files} onChange={change} />
            </>
          )}
          {step === 'people' && (
            <>
              <label className="switch-row">
                <Person odinId={identity} you>
                  <span className="person-note">{written.organizerSigns ? 'You sign it too' : 'You only send it'}</span>
                </Person>
                <input type="checkbox" role="switch" aria-label="I sign too" checked={written.organizerSigns} onChange={(e) => change({ organizerSigns: e.target.checked })} />
              </label>
              <PeoplePicker
                identity={identity}
                picked={picked}
                onPicked={setPicked}
                expected={expected}
                refused={refused}
                onRefused={setRefused}
                onSignInEnded={onSignInEnded}
              />
            </>
          )}
          {step === 'message' && (
            <MessageStep
              message={written.message}
              day={written.day}
              onChange={change}
              cancel={replaced && { title: replaced.title, message: cancelMessage, onChange: setCancelMessage }}
            />
          )}
          {step === 'review' && <LookItOver draft={draft} view={view} identity={identity} replaced={replaced} />}
        </Boundary>
      </div>

      <div className="step-bar">
        <div className="step-bar-in">
          <p id="step-problem" className="note" role="status">
            {problem}
          </p>
          {failed && (
            <p className="bad" role="alert">
              {failed}
            </p>
          )}
          {next ? (
            <Button disabled={!!problem} aria-describedby="step-problem" onClick={() => goOnAt(next)}>
              Next <Icon name="arrowForward" size={18} />
            </Button>
          ) : written.organizerSigns ? (
            <WithSigner
              identity={identity}
              onSignInEnded={onSignInEnded}
              onSignOut={onSignOut}
              waiting={
                <ViewFirst view={view}>
                  <Button busy busyLabel="Getting your key…">
                    {whatIsDone(draft)}
                  </Button>
                </ViewFirst>
              }
            >
              {(signer) => <ViewFirst view={view}>{send(signer)}</ViewFirst>}
            </WithSigner>
          ) : (
            send()
          )}
        </div>
      </div>

      {leavingFor !== undefined && (
        <Dialog
          title="Discard changes?"
          onDismiss={() => setLeavingFor(undefined)}
          buttons={
            <>
              <Button kind="text" onClick={() => setLeavingFor(undefined)}>
                Keep editing
              </Button>
              <Button kind="text" danger onClick={() => goTo(leavingFor)}>
                Discard
              </Button>
            </>
          }
        >
          <p>Your entries will be lost if you leave now.</p>
        </Dialog>
      )}
    </div>
  )
}
