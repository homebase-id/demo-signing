import { useId, useState, type ReactNode, type Ref } from 'react'
import { Button } from '../ui/Button'

type Props = { signed: string; boxRef?: Ref<HTMLTextAreaElement>; children: ReactNode }

export function SignedEnvelopeBox({ signed, boxRef, children }: Props) {
  const id = useId()
  const [copied, setCopied] = useState<string>()

  const copy = () =>
    navigator.clipboard.writeText(signed).then(
      () => setCopied('Copied.'),
      () => setCopied('Could not copy: select the text and copy it.'),
    )

  return (
    <>
      <div className="field">
        <label htmlFor={id}>The signed envelope</label>
        <textarea id={id} className="envelope" rows={14} readOnly value={signed} ref={boxRef} />
      </div>
      <div className="actions">
        <Button kind="tonal" onClick={copy}>
          Copy
        </Button>
        <a className="button outlined" download="signed-envelope.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(signed)}`}>
          Download
        </a>
        <span role="status">{copied}</span>
      </div>
      <p className="note">{children}</p>
    </>
  )
}
