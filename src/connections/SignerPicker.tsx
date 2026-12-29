import { useEffect, useRef, useState } from 'react'
import { clientFor } from '../auth/auth'
import type { Picked } from '../contracts/draft'
import { failureToShow } from '../files/refusal'
import { askSigner, listConnections, signerAnswerInWords } from './signers'

type Props = {
  identity: string
  picked: Picked[]
  onPicked: (change: (picked: Picked[]) => Picked[]) => void
  onSignInEnded: () => void
}

export function SignerPicker({ identity, picked, onPicked, onSignInEnded }: Props) {
  const [connections, setConnections] = useState<{ names: string[] } | { failed: string }>()
  const [chosen, setChosen] = useState('')
  const select = useRef<HTMLSelectElement>(null)

  useEffect(() => {
    let gone = false
    const load = async () => {
      try {
        const names = await listConnections(clientFor(identity))
        if (!gone) setConnections({ names })
      } catch (e) {
        const failed = failureToShow('Could not list your connections', identity, e, onSignInEnded)
        if (failed && !gone) setConnections({ failed })
      }
    }
    load()
    return () => {
      gone = true
    }
  }, [identity, onSignInEnded])

  // Everybody picked is asked once, also those who were there when the page opened
  const asking = useRef(new Set<string>())
  useEffect(() => {
    const ask = async (odinId: string) => {
      asking.current.add(odinId)
      try {
        const answer = await askSigner(clientFor(identity), odinId)
        onPicked((before) => before.map((one) => (one.odinId === odinId ? { odinId, answer } : one)))
      } catch (e) {
        // It fails only when the sign-in is over
        failureToShow('Not asked', identity, e, onSignInEnded)
      }
      asking.current.delete(odinId)
    }
    for (const { odinId, answer } of picked) if (!answer && !asking.current.has(odinId)) ask(odinId)
  }, [picked, identity, onPicked, onSignInEnded])

  const pick = (odinId: string) => {
    setChosen('')
    select.current?.focus() // for the next one: the Add button is now disabled
    onPicked((before) => [...before, { odinId }])
  }

  const left = connections && 'names' in connections ? connections.names.filter((name) => !picked.some((one) => one.odinId === name)) : []

  return (
    <>
      {picked.length > 0 && (
        <ul className="picked" aria-live="polite">
          {picked.map(({ odinId, answer }) => (
            <li key={odinId}>
              <span>
                <span className="who">{odinId}</span>{' '}
                <span className={!answer ? undefined : answer.is === 'ready' ? 'good' : 'bad'}>{signerAnswerInWords(answer)}</span>
              </span>
              <button
                type="button"
                className="button plain"
                aria-label={`Remove ${odinId}`}
                onClick={() => onPicked((before) => before.filter((one) => one.odinId !== odinId))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {!connections ? (
        <p>Loading your connections…</p>
      ) : 'failed' in connections ? (
        <p className="error">{connections.failed}</p>
      ) : connections.names.length === 0 ? (
        <p className="note">You have no connections yet. Connect to somebody in Homebase Chat to have them sign.</p>
      ) : (
        left.length > 0 && (
          <>
            <label htmlFor="signer">Add one of your connections</label>
            <div className="actions">
              <select id="signer" ref={select} value={chosen} onChange={(e) => setChosen(e.target.value)}>
                <option value="">Choose…</option>
                {left.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
              <button type="button" className="button plain" disabled={!chosen} onClick={() => pick(chosen)}>
                Add
              </button>
            </div>
          </>
        )
      )}
    </>
  )
}
