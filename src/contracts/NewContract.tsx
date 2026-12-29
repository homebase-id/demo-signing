import { useState } from 'react'
import { SignerPicker } from '../connections/SignerPicker'
import type { Signer } from '../envelope'
import { maxBytesTogether, maxFiles, sizeInWords } from '../files/chosenFiles'
import { maxMessage, type Contract } from '../files/contractFile'
import { FileList } from '../files/FileList'
import { WithSigner } from '../sign/WithSigner'
import { linkTo } from '../usePage'
import { draftInPlaceOf, maxTitle, type Draft } from './draft'
import { SendContract, type OnSent } from './SendContract'

type Props = {
  identity: string
  replaced?: Contract // the one that is cancelled when the new one is sent
  onSignInEnded: () => void
  onSignOut: () => void
  onSent: OnSent
}

const nothingYet: Draft = { title: '', message: '', day: '', files: [], organizerSigns: true, picked: [] }

export function NewContract({ identity, replaced, onSignInEnded, onSignOut, onSent }: Props) {
  const [{ picked: pickedAtFirst, ...writtenAtFirst }] = useState(() => (replaced ? draftInPlaceOf(replaced, identity) : nothingYet))
  const [written, setWritten] = useState(writtenAtFirst)
  const [picked, setPicked] = useState(pickedAtFirst)
  const [cancelMessage, setCancelMessage] = useState('')
  const [locked, setLocked] = useState(false)

  const write = (change: Partial<typeof written>) => setWritten((before) => ({ ...before, ...change }))
  const send = (signer?: Signer) => (
    <SendContract
      draft={{ ...written, picked }}
      organizer={identity}
      signer={signer}
      replacing={replaced && { contract: replaced, message: cancelMessage }}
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
      {replaced && (
        <p>
          In place of <span className="contract-title">{replaced.title}</span>, which is cancelled once this one is sent. Choose the files again.
        </p>
      )}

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

        {replaced && (
          <>
            <label htmlFor="cancel-message">Message with the cancelling of the old one (optional)</label>
            <textarea id="cancel-message" rows={3} maxLength={maxMessage} value={cancelMessage} onChange={(e) => setCancelMessage(e.target.value)} />
          </>
        )}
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
