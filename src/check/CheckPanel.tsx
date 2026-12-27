import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { useState } from 'react'
import { checkEnvelope, keyAnswerInWords, type EnvelopeCheck, type SignerCheck } from './checkEnvelope'

export function CheckPanel() {
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<EnvelopeCheck>()
  const [failed, setFailed] = useState<string>()

  const check = async () => {
    setBusy(true)
    setFailed(undefined)
    try {
      setResult(await checkEnvelope(pasted, getPublicSigningKey))
    } catch (e) {
      console.error(e)
      setFailed(e instanceof Error ? e.message : String(e))
    }
    setBusy(false)
  }

  return (
    <>
      <p>Paste a signed envelope to see whether it is what was signed, and by whom. You need not be signed in.</p>
      <label htmlFor="pasted">A signed envelope</label>
      <textarea
        id="pasted"
        className="envelope"
        rows={8}
        spellCheck={false}
        value={pasted}
        onChange={(e) => {
          setPasted(e.target.value)
          setResult(undefined)
          setFailed(undefined)
        }}
      />
      <div className="actions">
        <button type="button" className="button" disabled={busy || !pasted.trim()} onClick={check}>
          {busy ? 'Checking…' : 'Check'}
        </button>
      </div>

      <div className="result" aria-live="polite">
        {failed && <p className="error">Could not check: {failed}</p>}
        {result && <Result result={result} />}
      </div>
    </>
  )
}

function Result({ result }: { result: EnvelopeCheck }) {
  if (!result.read)
    return (
      <p>
        <strong className="bad">Not a signed envelope.</strong> {result.problem}
      </p>
    )

  return (
    <>
      {result.intact ? (
        <p>
          <strong className="good">Intact.</strong> The envelope and its signatures are what was signed.
        </p>
      ) : (
        <p>
          <strong className="bad">Not intact.</strong> {result.problem}
        </p>
      )}

      {result.intact && result.complete === true && (
        <p>
          <strong className="good">Complete.</strong> Everyone on its list of signers has signed.
        </p>
      )}
      {result.intact && result.complete === false && (
        <p>
          <strong className="bad">Not complete.</strong> Not everyone on its list of signers has signed.
        </p>
      )}

      <h3>Contents</h3>
      <ul>
        {result.contents.map((content, i) => (
          <li key={i}>
            <span className="who">{content.name}</span>, {content.length} {content.length === 1 ? 'byte' : 'bytes'}
          </li>
        ))}
      </ul>

      <h3>Signed by</h3>
      {result.signatures.length === 0 ? <p>Nobody.</p> : <Signers signers={result.signatures} />}

      {result.closures.length > 0 && (
        <>
          <h3>Closed by</h3>
          <Signers signers={result.closures} />
        </>
      )}

      <p className="note">
        Intact says nothing about whose a key is: anyone can make a key and sign in another's name. That is what the line
        about each key is for.
      </p>
    </>
  )
}

function Signers({ signers }: { signers: SignerCheck[] }) {
  return (
    <ul>
      {signers.map((signer, i) => (
        <li key={i}>
          <span className="who">{signer.identity}</span>
          {signer.role !== undefined && <> as {signer.role}</>}, {signer.time}
          <br />
          <span className={signer.key.is === 'published' ? 'good' : 'bad'}>{keyAnswerInWords(signer.identity, signer.key)}</span>
        </li>
      ))}
    </ul>
  )
}
