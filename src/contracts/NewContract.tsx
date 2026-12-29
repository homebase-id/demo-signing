import { useState } from 'react'
import { SignerPicker } from '../connections/SignerPicker'
import type { Signer } from '../envelope'
import { maxBytesTogether, maxFiles, sizeInWords } from '../files/chosenFiles'
import { FileList } from '../files/FileList'
import { WithSigner } from '../sign/WithSigner'
import { linkTo } from '../usePage'
import { maxMessage, maxTitle, type Draft, type Picked } from './draft'
import { SendContract, type Sent } from './SendContract'

type Props = { identity: string; onSignInEnded: () => void; onSignOut: () => void; onSent: (sent: Sent) => void }

const nothingYet: Omit<Draft, 'picked'> = { title: '', message: '', day: '', files: [], organizerSigns: true }

export function NewContract({ identity, onSignInEnded, onSignOut, onSent }: Props) {
  const [written, setWritten] = useState(nothingYet)
  const [picked, setPicked] = useState<Picked[]>([])
  const [locked, setLocked] = useState(false)

  const write = (change: Partial<typeof written>) => setWritten((before) => ({ ...before, ...change }))
  const send = (signer?: Signer) => (
    <SendContract
      draft={{ ...written, picked }}
      organizer={identity}
      signer={signer}
      onLocked={setLocked}
      onSent={onSent}
      onSignInEnded={onSignInEnded}
    />
  )

  return (
    <section>
      <p className="back">
        <a href={linkTo.contracts}>Back to your contracts</a>
      </p>
      <h2>New contract</h2>

      <fieldset disabled={locked}>
        <label htmlFor="title">Title</label>
        <input id="title" type="text" maxLength={maxTitle} value={written.title} onChange={(e) => write({ title: e.target.value })} />

        <label htmlFor="files">Files</label>
        <p className="note" id="files-limits">
          Up to {maxFiles} files, {sizeInWords(maxBytesTogether)} together at most.
        </p>
        <input
          id="files"
          type="file"
          multiple
          aria-describedby="files-limits"
          onChange={(e) => write({ files: Array.from(e.target.files ?? []) })}
        />
        {written.files.length > 0 && <FileList files={written.files} />}

        <h3>Who signs</h3>
        <label className="tick">
          <input type="checkbox" checked={written.organizerSigns} onChange={(e) => write({ organizerSigns: e.target.checked })} />I sign too
        </label>
        <SignerPicker identity={identity} picked={picked} onPicked={setPicked} onSignInEnded={onSignInEnded} />

        <label htmlFor="message">Message to them (optional)</label>
        <textarea id="message" rows={3} maxLength={maxMessage} value={written.message} onChange={(e) => write({ message: e.target.value })} />

        <label htmlFor="deadline">Sign by the end of (optional)</label>
        <input id="deadline" type="date" value={written.day} onChange={(e) => write({ day: e.target.value })} />
      </fieldset>

      {written.organizerSigns ? (
        <WithSigner identity={identity} onSignInEnded={onSignInEnded} onSignOut={onSignOut}>
          {send}
        </WithSigner>
      ) : (
        send()
      )}
    </section>
  )
}
