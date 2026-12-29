import { useEffect, useRef, useState } from 'react'
import { clientFor } from '../auth/auth'
import { byLetter, isPersonFound } from '../contracts/search'
import { failureToShow } from '../files/refusal'
import { Avatar } from '../people/Avatar'
import { useNames } from '../people/people'
import { Person } from '../people/Person'
import { Button } from '../ui/Button'
import { Icon, Spinner } from '../ui/Icon'
import { SearchField } from '../ui/SearchField'
import { askSigner, listConnections, signerAnswerInWords, type Picked, type SignerAnswer } from './signers'

export type Refused = Record<string, SignerAnswer>

type Props = {
  identity: string
  picked: Picked[]
  onPicked: (change: (picked: Picked[]) => Picked[]) => void
  expected: ReadonlySet<string> // who was on the contract that this one replaces: they are not dropped without a word
  refused: Refused // who cannot be on it, by what came of asking
  onRefused: (change: (refused: Refused) => Refused) => void
  onSignInEnded: () => void
}

// Chat's way of picking members: a search, the chosen as chips, and everybody under the letter they begin with. Who is
// picked is asked for the key of their drive at once; who has none is not picked, and the list says why
export function PeoplePicker({ identity, picked, onPicked, expected, refused, onRefused, onSignInEnded }: Props) {
  const [connections, setConnections] = useState<{ odinIds: string[] } | { failed: string }>()
  const [asked, setAsked] = useState(0)
  const [query, setQuery] = useState('')
  const names = useNames()

  useEffect(() => {
    let gone = false
    const load = async () => {
      try {
        const odinIds = await listConnections(clientFor(identity))
        if (!gone) setConnections({ odinIds })
      } catch (e) {
        const failed = failureToShow('Could not list your connections', identity, e, onSignInEnded)
        if (failed && !gone) setConnections({ failed })
      }
    }
    load()
    return () => {
      gone = true
    }
  }, [identity, asked, onSignInEnded])

  // Everybody picked is asked once, also those who were there when the page opened
  const asking = useRef(new Set<string>())
  useEffect(() => {
    const ask = async (odinId: string) => {
      asking.current.add(odinId)
      try {
        const answer = await askSigner(clientFor(identity), odinId)
        if (answer.is === 'ready' || expected.has(odinId)) onPicked((before) => before.map((one) => (one.odinId === odinId ? { odinId, answer } : one)))
        else {
          onRefused((before) => ({ ...before, [odinId]: answer }))
          onPicked((before) => before.filter((one) => one.odinId !== odinId))
        }
      } catch (e) {
        // It fails only when the sign-in is over
        failureToShow('Not asked', identity, e, onSignInEnded)
      }
      asking.current.delete(odinId)
    }
    for (const { odinId, answer } of picked) if (!answer && !asking.current.has(odinId)) ask(odinId)
  }, [picked, identity, expected, onPicked, onRefused, onSignInEnded])

  const isPicked = (odinId: string) => picked.some((one) => one.odinId === odinId)
  const remove = (odinId: string) => onPicked((before) => before.filter((one) => one.odinId !== odinId))
  const toggle = (odinId: string) => {
    if (isPicked(odinId)) return remove(odinId)
    onRefused((before) => Object.fromEntries(Object.entries(before).filter(([who]) => who !== odinId)))
    onPicked((before) => [...before, { odinId }])
  }

  // Who is picked is there to be removed whatever becomes of the list, and also when they are not in it any more
  const chips = <Chips picked={picked} onRemove={remove} />
  if (!connections)
    return (
      <div className="picker">
        {chips}
        <p className="loading" role="status">
          <Spinner size={24} /> Loading your connections…
        </p>
      </div>
    )
  if ('failed' in connections)
    return (
      <div className="picker">
        {chips}
        <div className="notice bad" role="alert">
          <Icon name="error" />
          <div>
            <p>{connections.failed}</p>
            <Button
              kind="text"
              onClick={() => {
                setConnections(undefined)
                setAsked(asked + 1)
              }}
            >
              Try again
            </Button>
          </div>
        </div>
      </div>
    )
  if (connections.odinIds.length === 0)
    return (
      <div className="picker">
        {chips}
        <p className="note">You have no connections yet. Connect to somebody in Homebase Chat to have them sign.</p>
      </div>
    )

  const found = connections.odinIds.filter((odinId) => isPersonFound(query, odinId, names))
  return (
    <div className="picker">
      <SearchField label="Search your connections" value={query} onChange={setQuery} />
      {chips}
      {found.length === 0 && (
        <p className="nothing-found" role="status">
          No results found for '{query.trim()}'
        </p>
      )}
      {byLetter(found).map(({ letter, odinIds }) => (
        <section key={letter} aria-label={letter}>
          <h3 className="letter">{letter}</h3>
          <ul className="plain">
            {odinIds.map((odinId) => (
              <li key={odinId}>
                <Row odinId={odinId} picked={picked.find((one) => one.odinId === odinId)} refused={refused[odinId]} onToggle={() => toggle(odinId)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function Chips({ picked, onRemove }: { picked: Picked[]; onRemove: (odinId: string) => void }) {
  const names = useNames()
  const row = useRef<HTMLUListElement>(null)
  const before = useRef(picked.length)
  useEffect(() => {
    if (picked.length > before.current) row.current?.lastElementChild?.scrollIntoView({ block: 'nearest', inline: 'end' })
    before.current = picked.length
  }, [picked.length])

  if (picked.length === 0) return null
  return (
    <ul className="chips" ref={row} aria-label="Picked">
      {picked.map(({ odinId, answer }) => (
        <li key={odinId}>
          <button
            type="button"
            className={answer && answer.is !== 'ready' ? 'chip warning' : 'chip'}
            aria-label={`Remove ${odinId}`}
            title={`${odinId}: ${signerAnswerInWords(answer)}`}
            onClick={() => onRemove(odinId)}
          >
            {answer ? <Avatar odinId={odinId} size={28} /> : <Spinner size={24} />}
            <span className="chip-text">
              {names.has(odinId) && <bdi>{names.get(odinId)}</bdi>}
              <span className={names.has(odinId) ? 'chip-domain' : undefined}>{odinId}</span>
            </span>
            <Icon name="close" size={18} />
          </button>
        </li>
      ))}
    </ul>
  )
}

type RowProps = { odinId: string; picked?: Picked; refused?: SignerAnswer; onToggle: () => void }

function Row({ odinId, picked, refused, onToggle }: RowProps) {
  const answer = picked?.answer ?? refused
  // Who could not be reached may be a moment later
  const canBePicked = !!picked || !refused || refused.is === 'not reached'
  const isAsked = !!picked && !picked.answer
  const reason = isAsked ? signerAnswerInWords(undefined) : answer && answer.is !== 'ready' ? signerAnswerInWords(answer) : undefined
  return (
    <button
      type="button"
      role="checkbox"
      className="pick"
      aria-checked={!!picked}
      aria-disabled={!canBePicked}
      onClick={() => canBePicked && onToggle()}
    >
      <Person odinId={odinId} />
      {reason && <span className={isAsked ? 'reason' : 'reason warning'}>{reason}</span>}
      {isAsked ? <Spinner size={24} /> : <Icon name={picked ? 'checkCircle' : 'circle'} />}
    </button>
  )
}
