import { useState } from 'react'
import type { Contract } from '../files/contractFile'
import { oneLine } from '../people/name'
import { Person } from '../people/Person'
import { Documents } from '../preview/Documents'
import { Icon } from '../ui/Icon'
import { deadlineOf, timeInWords } from './deadline'
import type { Draft } from './draft'

// The whole, as it goes out: the documents as those who sign will see them, everybody on it, the message and the deadline
export function LookItOver({ draft, identity, replaced }: { draft: Draft; identity: string; replaced?: Contract }) {
  const { title, message, day, files, organizerSigns, picked } = draft
  const [documents] = useState(() =>
    files.map((file, i) => ({ key: `${i} ${file.name}`, name: oneLine(file.name), size: file.size, type: file.type, read: async () => file as Blob })),
  )
  const deadline = deadlineOf(day)

  return (
    <>
      <h3 className="look-title">
        <bdi>{oneLine(title.trim())}</bdi>
      </h3>
      <div className="look-documents">
        <Documents files={documents} failedInWords={() => 'This file could not be read. Go back and choose it again.'} />
      </div>

      <section>
        <h3 className="section-title">Who signs</h3>
        <ul className="rows people">
          {organizerSigns && (
            <li>
              <Person odinId={identity} you />
            </li>
          )}
          {picked.map(({ odinId }) => (
            <li key={odinId}>
              <Person odinId={odinId} />
            </li>
          ))}
        </ul>
        {!organizerSigns && <p className="note">You send it, and do not sign it.</p>}
      </section>

      <section>
        <h3 className="section-title">Message</h3>
        {message.trim() ? <p className="said">{message.trim()}</p> : <p className="note">No message.</p>}
      </section>

      <section>
        <h3 className="section-title">Deadline</h3>
        {deadline ? (
          <p className="fact">
            <Icon name="event" size={18} /> {timeInWords(deadline)}
          </p>
        ) : (
          <p className="note">No deadline.</p>
        )}
      </section>

      {replaced && (
        <p className="note">
          <bdi className="who">{replaced.title}</bdi> is cancelled once this one is sent.
        </p>
      )}
    </>
  )
}
