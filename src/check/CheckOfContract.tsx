import { SignedEnvelopeBox } from '../sign/SignedEnvelopeBox'
import { fileAnswerInWords, signatureInWords, type ContractCheck, type FileAnswer } from './checkContract'
import { Result } from './CheckPanel'

// No colour while a file is not read yet
const answerClass = (answer: FileAnswer) => (answer === 'waiting' ? undefined : answer === 'held' ? 'good' : 'bad')

// In plain words, with what the envelope says of itself behind Details
export function CheckOfContract({ check: { files, envelope, json }, signers }: { check: ContractCheck; signers: string[] }) {
  return (
    <>
      <ul>
        {files.map((file, i) => (
          <li key={i}>
            <span className="who">{file.name}</span> <span className={answerClass(file.answer)}>{fileAnswerInWords(file.answer)}</span>
          </li>
        ))}
      </ul>

      {envelope?.read && envelope.intact && (
        <ul>
          {signers.map((signer) => {
            const { words, is } = signatureInWords(
              signer,
              envelope.signatures.find((signature) => signature.identity === signer),
            )
            return (
              <li key={signer}>
                <span className="who">{signer}</span> <span className={is}>{words}</span>
              </li>
            )
          })}
        </ul>
      )}
      {envelope?.read && !envelope.intact && (
        <p>
          <strong className="bad">The signatures do not hold.</strong> This is not what was signed.
        </p>
      )}

      {envelope && (
        <details>
          <summary>Details</summary>
          <Result result={envelope} waiting />
          {json && <SignedEnvelopeBox signed={json}>The signed envelope as it came with the contract. The Tools page checks it too.</SignedEnvelopeBox>}
        </details>
      )}
    </>
  )
}
