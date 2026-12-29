import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { sizeInWords } from '../files/chosenFiles'
import { Icon, Spinner } from '../ui/Icon'
import { FileTile } from './FileTile'
import type { PagesView } from './pagesView'
import { contentOf, isShownHere, kindOf, type Content } from './previewKind'
import { renderPdf } from './renderPdf'
import { renderPicture } from './renderPicture'
import { theEnd, type Noted } from './viewed'
import { watchPages } from './watchPages'

// A document to show: one that is stored, or one chosen on this device
export interface ShownFile {
  key: string // another one when its content is another
  name: string
  size: number
  read?: () => Promise<Blob> // none when nothing came for it
  onItsWay?: boolean // nothing came yet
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

type State = { is: 'reading' } | { is: 'here'; content: Content } | { is: 'not read'; line: string }

// Mounted for one document, by its key. The document fills the place it is given
export function DocumentView({ file, notWhole = [], asked, note, failedInWords, children }: Props) {
  const [state, setState] = useState<State>({ is: 'reading' })
  const [notShown, setNotShown] = useState<string>()

  const read = useEffectEvent(async () => contentOf(file.name, new Uint8Array(await (await file.read!()).arrayBuffer())))
  const here = useEffectEvent((content: Content) => {
    setState({ is: 'here', content })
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
        if (line) setState({ is: 'not read', line })
      },
    )
    return () => {
      gone = true
    }
  }, [canRead])

  const card = (title: string, text?: string) => (
    <Card file={file} title={title} text={text}>
      {children}
    </Card>
  )
  if (file.onItsWay) return card('The documents are still on their way', 'Nobody can sign without them.')
  if (!file.read) return card('This file did not come with the contract', 'The contract names it, so nobody can sign without it.')
  if (file.isAnother) return <Card file={file} title="This is not the document the contract names" text="It is not shown, and nobody can sign with it." />
  if (!kindOf(file.name)) return card('No preview for this file type', readElsewhere)
  if (!isShownHere(file)) return card('Too large to be shown here', readElsewhere)
  if (state.is === 'not read') return card(state.line)
  if (notShown) return card(notShown, readElsewhere)
  if (state.is === 'reading')
    return (
      <p className="preview-loading" role="status">
        <Spinner size={24} /> Loading {file.name}…
      </p>
    )
  const { content } = state
  if (content.is === 'not shown') return card("Can't show this file", `${content.why} ${readElsewhere}`)
  const onFailed = () => {
    const why = content.is === 'pdf' ? "Can't show this PDF" : "Can't show this image"
    setNotShown(why)
    note({ is: 'not whole', why })
  }
  return (
    <>
      {content.is === 'text' ? <Text {...content} name={file.name} note={note} /> : <Pages {...content} name={file.name} asked={asked} note={note} onFailed={onFailed} />}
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

type PagesProps = { is: 'pdf' | 'picture'; blob: Blob; name: string; asked: Asked; note: (what: Noted) => void; onFailed: () => void }

function Pages({ is, blob, name, asked, note, onFailed }: PagesProps) {
  const host = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<PagesView>()
  const failed = useEffectEvent(onFailed)
  const noted = useEffectEvent(note)

  useEffect(() => {
    let gone = false
    const shown = (is === 'pdf' ? renderPdf : renderPicture)(host.current!, blob, name, (what) => noted(what))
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
  }, [is, blob, name])
  useEffect(() => {
    if (view) takeFocus(view.scroller)
  }, [view])

  // Asked while it is on the screen, and not to come to it
  const answered = useRef(asked)
  useEffect(() => {
    if (answered.current === asked) return
    answered.current = asked
    if (asked.page !== undefined) view?.goTo(asked.page)
  }, [asked, view])

  return (
    <>
      {!view && (
        <p className="preview-loading" role="status">
          <Spinner size={24} /> Loading {is === 'pdf' ? 'PDF' : 'the picture'}…
        </p>
      )}
      <div className="preview-host" ref={host} hidden={!view} />
    </>
  )
}

function Text({ text, cut, name, note }: { text: string; cut: boolean; name: string; note: (what: Noted) => void }) {
  const scroller = useRef<HTMLDivElement>(null)
  const drawn = useRef<HTMLPreElement>(null)
  const noted = useEffectEvent(note)
  useEffect(() => {
    noted({ is: 'drawn', pages: 1 })
    if (cut) noted({ is: 'not whole', why: 'Only the first 2 MB are shown.' })
    takeFocus(scroller.current!)
    const watching = watchPages(scroller.current!, [{ element: drawn.current!, parts: theEnd, isShown: () => true }], (page) => noted({ is: 'seen', page }))
    return watching.disconnect
  }, [cut])

  return (
    <div className="preview-text" ref={scroller} tabIndex={0} role="region" aria-label={`Contents of ${name}`}>
      <pre dir="auto" ref={drawn}>
        {text}
      </pre>
      {cut && (
        <p className="note">
          <Icon name="error" size={18} /> Only the first 2 MB are shown.
        </p>
      )}
    </div>
  )
}
