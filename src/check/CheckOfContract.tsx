import type { ReactNode } from 'react'
import { oneLine } from '../people/name'
import { PersonName } from '../people/Person'
import { SignedEnvelopeBox } from '../sign/SignedEnvelopeBox'
import { Icon, Spinner } from '../ui/Icon'
import { closureInWords, fileAnswerInWords, signatureInWords, type ContractCheck, type FileAnswer } from './checkContract'
import { Result } from './CheckPanel'

type Is = 'good' | 'bad' | 'busy' | undefined

const Checked = ({ is, children }: { is: Is; children: ReactNode }) => (
  <li className="checked">
    <span className={`state ${is ?? 'waiting'}`}>
      {is === 'busy' ? <Spinner /> : <Icon name={is === 'good' ? 'checkCircle' : is === 'bad' ? 'error' : 'dot'} size={is ? 20 : 8} />}
    </span>
    <span>{children}</span>
  </li>
)

const isOf: Record<FileAnswer, Is> = {
  waiting: 'busy',
  held: 'good',
  'on its way': undefined,
  'not held': 'bad',
}

// In plain words, with what the envelope says of itself behind Details
export function CheckOfContract({ check: { files, envelope, json }, signers }: { check: ContractCheck; signers: string[] }) {
  return (
    <>
      <ul className="plain">
        {files.map(({ name, answer }, i) => (
          <Checked key={i} is={isOf[answer]}>
            <bdi className="who">{oneLine(name)}</bdi> {fileAnswerInWords(answer)}
          </Checked>
        ))}

        {envelope?.read &&
          envelope.intact &&
          signers.map((signer) => {
            const signature = envelope.signatures.find((one) => one.identity === signer)
            const { words, is } = signatureInWords(signer, signature)
            return (
              <Checked key={signer} is={signature?.key?.is === 'asking' ? 'busy' : is}>
                <PersonName odinId={signer} /> {words}
              </Checked>
            )
          })}
        {envelope?.read &&
          envelope.intact &&
          envelope.closures.map((closure, i) => {
            const { words, is } = closureInWords(closure.identity, closure)
            return (
              <Checked key={i} is={closure.key?.is === 'asking' ? 'busy' : is}>
                <PersonName odinId={closure.identity} /> {words}
              </Checked>
            )
          })}
        {envelope && !(envelope.read && envelope.intact) && (
          <Checked is="bad">
            <strong>The signatures do not hold.</strong> This is not what was signed, and no document was compared with it.
          </Checked>
        )}
      </ul>

      {envelope && (
        <details>
          <summary>Details</summary>
          <Result result={envelope} waiting />
          <SignedEnvelopeBox signed={json}>The signed envelope. The Demo page checks it too.</SignedEnvelopeBox>
        </details>
      )}
    </>
  )
}
