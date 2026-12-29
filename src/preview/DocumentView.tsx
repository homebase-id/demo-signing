import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { sizeInWords } from '../files/chosenFiles'
import { Button } from '../ui/Button'
import { Spinner } from '../ui/Icon'
import { FileTile } from './FileTile'
import type { PagesView } from './pagesView'
import { contentOf, isShownHere, kindOf, type Content } from './previewKind'
import { readAgain, type Reading } from './reading'
import { renderPdf } from './renderPdf'
import { renderPicture } from './renderPicture'
import { renderText } from './renderText'
import type { Noted } from './viewed'

// A document to show: one that is stored, or one chosen on this device
export interface ShownFile {
  key: string // another one when its content is another
  name: string
  size: number
  read?: () => Promise<Blob> // none when nothing is there for it
  missing?: string // and then why
  isAnother?: boolean // what came is not what the contract names: nothing of it is shown or saved
}

// The reader asked to see what is left: how often, and at which page of this document
export interface Asked {
  times: number
  page?: number
}

type Props = {
  file: ShownFile
  notWhole?: readonly string[] // why not, as it came out when it was drawn
  asked: Asked
  note: (what: Noted) => void // what the reader has seen of it
  failedInWords: (error: unknown) => string | undefined // none when the sign-in is over
  children?: ReactNode // what else can be done with it: where it says that it is not shown, or not all of it
}

// Calls when the reader asks for what is left while this document is on the screen, and not when that brings it there
function useAsked(asked: Asked, answer: (asked: Asked) => void) {
  const answered = useRef(asked)
  const now = useEffectEvent(answer)
  useEffect(() => {
    if (answered.current === asked) return
    answered.current = asked
    now(asked)
  }, [asked])
}

// Mounted for one document, by its key. The document fills the place it is given
export function DocumentView({ file, notWhole = [], asked, note, failedInWords, children }: Props) {
  const [state, setState] = useState<Reading>({ is: 'reading', tries: 0 })
  const [notShown, setNotShown] = useState<string>()

  const read = useEffectEvent(async () => contentOf(file.name, new Uint8Array(await (await file.read!()).arrayBuffer())))
  const here = useEffectEvent((content: Content) => {
    setState(({ tries }) => ({ is: 'here', content, tries }))
    if (content.is === 'not shown') note({ is: 'not whole', why: content.why })
  })
  const lineFor = useEffectEvent(failedInWords)
  const canRead = !!file.read && !file.isAnother && isShownHere(file)
  useEffect(() => {
    if (!canRead) return
    let gone = false
    read().then(
      (content) => gone || here(content),
      (e) => {
        const line = gone ? undefined : lineFor(e)
        if (line) setState(({ tries }) => ({ is: 'not read', line, tries }))
      },
    )
    return () => {
      gone = true
    }
  }, [canRead, state.tries])
  const again = () => setState(readAgain)
  useAsked(asked, again)

  const card = (title: string, text?: string, instead: ReactNode = children) => (
    <Card file={file} title={title} text={text}>
      {instead}
    </Card>
  )
  if (file.isAnother) return card('What came is not the document the contract names', 'It is not shown, and nobody can sign with it.', null)
  if (!file.read) return card(file.missing ?? 'It is not there')
  if (!kindOf(file.name)) return card('No preview for this file type', readElsewhere)
  if (!isShownHere(file)) return card('Too large to be shown here', readElsewhere)
  if (state.is === 'not read')
    return card(
      state.line,
      undefined,
      <Button kind="tonal" icon="refresh" onClick={again}>
        Try again
      </Button>,
    )
  if (notShown) return card(notShown, readElsewhere)
  if (state.is === 'reading') return <Loading what={file.name} />
  const { content } = state
  if (content.is === 'not shown') return card("Can't show this file", `${content.why} ${readElsewhere}`)
  const onFailed = () => {
    const why = content.is === 'pdf' ? "Can't show this PDF" : "Can't show this image"
    setNotShown(why)
    note({ is: 'not whole', why })
  }
  return (
    <>
      <Pages content={content} name={file.name} asked={asked} note={note} onFailed={onFailed} />
      {notWhole.length > 0 && (
        <div className="preview-not-whole">
          <p className="note">
            Not all of it can be shown here. {notWhole.join(' ')} {readElsewhere}
          </p>
          {children}
        </div>
      )}
    </>
  )
}

const readElsewhere = 'Download it and read it outside this app.'

const Loading = ({ what }: { what: string }) => (
  <p className="preview-loading" role="status">
    <Spinner size={24} /> Loading {what}…
  </p>
)

// The reader asked for this document, and may have to wait for it: the keyboard then goes on in what scrolls
function takeFocus(scroller: HTMLElement) {
  if (document.activeElement === scroller.closest('.document')) scroller.focus({ preventScroll: true })
}

function Card({ file, title, text, children }: { file: ShownFile; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="preview-card">
      <FileTile name={file.name} size={72} />
      <p className="preview-card-name">
        <bdi>{file.name}</bdi>
      </p>
      <p className="note">{sizeInWords(file.size)}</p>
      <p>{title}</p>
      {text && <p className="note">{text}</p>}
      {children}
    </div>
  )
}

type PagesProps = { content: Exclude<Content, { is: 'not shown' }>; name: string; asked: Asked; note: (what: Noted) => void; onFailed: () => void }

function Pages({ content, name, asked, note, onFailed }: PagesProps) {
  const host = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<PagesView>()
  const failed = useEffectEvent(onFailed)
  const noted = useEffectEvent(note)

  useEffect(() => {
    let gone = false
    const tell = (what: Noted) => noted(what)
    const shown =
      content.is === 'text'
        ? renderText(host.current!, content, name, tell)
        : content.is === 'pdf'
          ? renderPdf(host.current!, content.blob, name, tell)
          : renderPicture(host.current!, content, name, tell)
    shown.done.then(
      (now) => gone || setView(now),
      (e) => {
        if (gone) return
        console.warn(`${name} cannot be shown`, e)
        failed()
      },
    )
    return () => {
      gone = true
      shown.close()
    }
  }, [content, name])
  useEffect(() => {
    if (view) takeFocus(view.scroller)
  }, [view])
  useAsked(asked, ({ page }) => {
    if (page !== undefined) view?.goTo(page)
  })

  return (
    <>
      {!view && <Loading what={name} />}
      <div className="preview-host" ref={host} hidden={!view} />
    </>
  )
}
