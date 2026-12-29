import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { useRef, useState } from 'react'
import { oneLine } from '../people/name'
import { Button } from '../ui/Button'
import { checkEnvelope, keyAnswerInWords, whoseIs, type EnvelopeCheck, type KeyAnswer, type SignerCheck } from './checkEnvelope'
import { answered, finished, isCheckingFor, noCheck, shownFor, started } from './checkRuns'

export function CheckPanel() {
  const [pasted, setPasted] = useState('')
  const [givenText, setGivenText] = useState('')
  const [last, setLast] = useState(noCheck)
  const runs = useRef(0)

  const check = async () => {
    const run = ++runs.current
    setLast(started(run, pasted, givenText))
    try {
      const show = (check: EnvelopeCheck) => setLast((state) => answered(state, run, check))
      await checkEnvelope(pasted, getPublicSigningKey, show, givenText)
    } catch (e) {
      console.error(e)
      setLast((state) => answered(state, run, 'failed'))
    }
    setLast((state) => finished(state, run))
  }

  const busy = isCheckingFor(last, pasted, givenText)
  const shown = shownFor(last, pasted, givenText)

  return (
    <>
      <p className="note">Paste a signed envelope to see whether it is what was signed, and by whom. You need not be signed in.</p>
      <div className="field">
        <label htmlFor="pasted">A signed envelope</label>
        <textarea id="pasted" className="envelope" rows={8} spellCheck={false} value={pasted} onChange={(e) => setPasted(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="given">The text you were given with it (optional)</label>
        <textarea id="given" rows={4} value={givenText} onChange={(e) => setGivenText(e.target.value)} />
      </div>
      <div className="actions">
        <Button disabled={!pasted.trim()} busy={busy} busyLabel="Checking…" onClick={check}>
          Check
        </Button>
      </div>

      <div className="result" aria-live="polite">
        {shown === 'failed' && <p className="bad">Could not check this envelope: something went wrong in this browser.</p>}
        {shown && shown !== 'failed' && <Result result={shown} />}
      </div>
    </>
  )
}

// What is said of an envelope, a pasted one or one stored with its files. "waiting" is for a contract, where it is no
// fault that not everyone has signed yet
export function Result({ result, waiting }: { result: EnvelopeCheck; waiting?: boolean }) {
  if (!result.read)
    return (
      <p>
        <strong className="bad">Not a signed envelope.</strong> {oneLine(result.problem)}
      </p>
    )

  const names = [...new Set([...result.signatures, ...result.closures].map((signer) => signer.identity))]

  return (
    <>
      {result.intact ? (
        <p>
          <strong className="good">Intact.</strong> The envelope and its signatures are what was signed.
        </p>
      ) : (
        <p>
          <strong className="bad">Not intact.</strong> {oneLine(result.problem ?? '')}
        </p>
      )}

      {typeof result.givenTextIs === 'string' && (
        <p>
          <strong className="good">The text matches.</strong> It is what this envelope holds as{' '}
          <span className="who">{oneLine(result.givenTextIs)}</span>.
        </p>
      )}
      {result.givenTextIs === false && (
        <p>
          <strong className="bad">The text does not match.</strong> It is nothing this envelope holds: one letter, space
          or line break more or less is enough.
        </p>
      )}

      {result.intact && result.complete === true && (
        <p>
          <strong className="good">Complete.</strong> It carries a signature in the name of everyone on its list of signers.
        </p>
      )}
      {result.intact && result.complete === false && (
        <p>
          <strong className={waiting ? undefined : 'bad'}>Not complete.</strong> Not everyone on its list of signers has signed.
        </p>
      )}

      <h4>Contents</h4>
      <ul>
        {result.contents.map((content, i) => (
          <li key={i}>
            <span className="who">{oneLine(content.name)}</span>, {content.length} {content.length === 1 ? 'byte' : 'bytes'}
          </li>
        ))}
      </ul>

      {result.intact ? (
        <>
          <h4>Signed by</h4>
          <Signers signers={result.signatures} />

          {result.closures.length > 0 && (
            <>
              <h4>Closed by</h4>
              <Signers signers={result.closures} />
            </>
          )}

          <p className="note">
            Intact, complete and a text that matches say nothing about whose a key is: anyone can make a key and sign in
            another's name. That is what the line about each key is for.
          </p>
        </>
      ) : (
        names.length > 0 && (
          <>
            <h4>Names in the envelope</h4>
            <p>The envelope is not intact, so nothing shows that any of them signed it. None was asked for its key.</p>
            <ul>
              {names.map((name) => (
                <li key={name} className="who">
                  {name}
                </li>
              ))}
            </ul>
          </>
        )
      )}
    </>
  )
}

// No colour while the identity has not answered
const keyClass = (key: KeyAnswer) => (key.is === 'asking' ? undefined : whoseIs(key) === 'theirs' ? 'good' : 'bad')

function Signers({ signers }: { signers: SignerCheck[] }) {
  return (
    <ul>
      {signers.map((signer, i) => (
        <li key={i}>
          <span className="who">{signer.identity}</span>
          {signer.role !== undefined && <> as {oneLine(signer.role)}</>}, {signer.time}
          {signer.key && (
            <>
              <br />
              <span className={keyClass(signer.key)}>{keyAnswerInWords(signer.identity, signer.key)}</span>
            </>
          )}
        </li>
      ))}
    </ul>
  )
}
