import { useId, useState, type ReactNode, type Ref } from 'react'

type Props = { signed: string; boxRef?: Ref<HTMLTextAreaElement>; children: ReactNode }

// A signed envelope as JSON, to copy or download; the children are the note below it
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
      <label htmlFor={id}>The signed envelope</label>
      <textarea id={id} className="envelope" rows={14} readOnly value={signed} ref={boxRef} />
      <div className="actions">
        <button type="button" className="button" onClick={copy}>
          Copy
        </button>
        <a className="button" download="signed-envelope.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(signed)}`}>
          Download
        </a>
        <span role="status">{copied}</span>
      </div>
      <p className="note">{children}</p>
    </>
  )
}
