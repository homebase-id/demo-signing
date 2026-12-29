import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { DocumentView, type ShownFile } from './DocumentView'
import { FileTile } from './FileTile'

type Props = {
  files: ShownFile[]
  failedInWords: (error: unknown) => string | undefined
  underCard?: (file: ShownFile, index: number) => ReactNode
}

// The first document, with a row of tabs when there are more
export function Documents({ files, failedInWords, underCard }: Props) {
  const id = useId()
  const tabs = useRef<HTMLDivElement>(null)
  const [chosen, setChosen] = useState(0)
  const at = Math.min(chosen, files.length - 1)
  const file = files[at]

  // The row may be wider than the screen
  useEffect(() => {
    tabs.current?.children[at]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [at])

  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1 + files.length, Home: 0, End: files.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    setChosen(to % files.length)
    ;(tabs.current!.children[to % files.length] as HTMLElement).focus()
  }

  if (!file) return null
  return (
    <div className="documents">
      {files.length > 1 && (
        <div className="tabs" role="tablist" aria-label="Documents" ref={tabs} onKeyDown={onKeyDown}>
          {files.map((one, i) => (
            <button
              key={one.key}
              type="button"
              role="tab"
              id={`${id}-tab-${i}`}
              aria-selected={i === at}
              aria-controls={`${id}-panel`}
              tabIndex={i === at ? 0 : -1}
              onClick={() => setChosen(i)}
            >
              <FileTile file={one} size={24} />
              <bdi>{one.name}</bdi>
            </button>
          ))}
        </div>
      )}
      <div
        className="document"
        id={`${id}-panel`}
        {...(files.length > 1 ? { role: 'tabpanel', 'aria-labelledby': `${id}-tab-${at}` } : { role: 'region', 'aria-label': `Document ${file.name}` })}
      >
        <DocumentView key={file.key} file={file} failedInWords={failedInWords}>
          {underCard?.(file, at)}
        </DocumentView>
      </div>
    </div>
  )
}
