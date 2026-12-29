import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Icon } from '../ui/Icon'
import { DocumentView, type ShownFile } from './DocumentView'
import { FileTile } from './FileTile'
import type { View } from './useViewing'
import { howViewed } from './viewed'

type Props = {
  view: View
  failedInWords: (error: unknown) => string | undefined
  underCard: (file: ShownFile, index: number) => ReactNode // where a document is not shown, or not all of it
}

// One document, with a row of tabs when there are more, and a tick on each that was viewed
export function Documents({ view, failedInWords, underCard }: Props) {
  const { files, at, choose, viewing, note, asked } = view
  const id = useId()
  const tabs = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const file = files[at]

  // The row may be wider than the screen
  useEffect(() => {
    tabs.current?.children[at]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [at])

  // The reader asked for it: it comes on the screen, and the keyboard goes on in it
  const answered = useRef(asked)
  useEffect(() => {
    if (answered.current === asked) return
    answered.current = asked
    panel.current?.parentElement?.scrollIntoView({ block: 'start' })
    const inside = (of: string) => panel.current?.querySelector<HTMLElement>(of)
    ;(inside('.preview-card button, .preview-not-whole button') ?? inside('[role=region]') ?? panel.current)?.focus({ preventScroll: true })
  }, [asked])

  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1 + files.length, Home: 0, End: files.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    choose(to % files.length)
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
              onClick={() => choose(i)}
            >
              <FileTile file={one} size={24} />
              <bdi>{one.name}</bdi>
              {howViewed(one, viewing) === 'viewed' && (
                <span className="tab-viewed" role="img" aria-label="viewed">
                  <Icon name="check" size={16} />
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      <div
        className="document"
        ref={panel}
        tabIndex={-1}
        id={`${id}-panel`}
        {...(files.length > 1 ? { role: 'tabpanel', 'aria-labelledby': `${id}-tab-${at}` } : { role: 'region', 'aria-label': `Document ${file.name}` })}
      >
        <DocumentView
          key={file.key}
          file={file}
          notWhole={viewing.notWhole.has(file.key)}
          onEnd={() => note('ended', file.key)}
          onNotWhole={() => note('notWhole', file.key)}
          failedInWords={failedInWords}
        >
          {underCard(file, at)}
        </DocumentView>
      </div>
    </div>
  )
}
