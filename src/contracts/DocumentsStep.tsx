import { useRef } from 'react'
import { maxBytesTogether, maxFiles, sizeInWords } from '../files/chosenFiles'
import { maxTitle } from '../files/contractFile'
import { oneLine } from '../people/name'
import { FileTile } from '../preview/FileTile'
import { Button, IconButton } from '../ui/Button'
import type { Draft } from './draft'

type Props = Pick<Draft, 'title' | 'files'> & { onChange: (change: Partial<Pick<Draft, 'title' | 'files'>>) => void }

export function DocumentsStep({ title, files, onChange }: Props) {
  const chooser = useRef<HTMLInputElement>(null)
  const choose = useRef<HTMLButtonElement>(null)

  return (
    <>
      <div className="field">
        <label htmlFor="title">Title</label>
        <input id="title" type="text" autoComplete="off" maxLength={maxTitle} value={title} onChange={(e) => onChange({ title: e.target.value })} />
      </div>

      {files.length > 0 && (
        <ul className="rows" aria-label="Documents">
          {files.map((file, i) => (
            <li key={`${i} ${file.name}`} className="file-row">
              <FileTile name={file.name} />
              <span className="file-text">
                <bdi>{oneLine(file.name)}</bdi>
                <span className="note">{sizeInWords(file.size)}</span>
              </span>
              <IconButton
                icon="close"
                label={`Remove ${oneLine(file.name)}`}
                onClick={() => {
                  onChange({ files: files.filter((_, at) => at !== i) })
                  choose.current?.focus()
                }}
              />
            </li>
          ))}
        </ul>
      )}
      <input
        ref={chooser}
        id="files"
        type="file"
        multiple
        hidden
        onChange={(e) => {
          onChange({ files: [...files, ...Array.from(e.target.files ?? [])] })
          e.target.value = '' // the same file can be chosen again after it was removed
        }}
      />
      <div>
        <Button kind="tonal" icon="uploadFile" ref={choose} aria-describedby="files-limits" onClick={() => chooser.current?.click()}>
          {files.length ? 'Add documents' : 'Choose documents'}
        </Button>
      </div>
      <p className="note" id="files-limits">
        Up to {maxFiles} files, {sizeInWords(maxBytesTogether)} together at most.
      </p>
    </>
  )
}
