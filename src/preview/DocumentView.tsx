import { useEffect, useEffectEvent, useRef, useState, type ReactNode, type RefObject } from 'react'
import { sizeInWords } from '../files/chosenFiles'
import { Icon, Spinner } from '../ui/Icon'
import { FileTile } from './FileTile'
import { isShownHere, previewOf, textToShow, type Preview } from './previewKind'
import { renderPdf, type Seen } from './renderPdf'
import { watchEnd } from './watchEnd'

// A document to show: one that is stored, or one chosen on this device
export interface ShownFile {
  key: string // another one when its content is another
  name: string
  size: number
  type: string
  read?: (type: string) => Promise<Blob> // none when nothing came for it
  onItsWay?: boolean // nothing came yet
  isAnother?: boolean // what came is not what the contract names: nothing of it is shown or saved
}

type Props = Seen & {
  file: ShownFile
  notWhole: boolean // that came out as it was drawn
  failedInWords: (error: unknown) => string | undefined // none when the sign-in is over
  children?: ReactNode // what else can be done with it: where it says that it is not shown, or not all of it
}

type State = { is: 'reading' } | { is: 'here'; blob: Blob } | { is: 'not read'; line: string }

// Mounted for one document, by its key. The document fills the place it is given
export function DocumentView({ file, notWhole, onEnd, onNotWhole, failedInWords, children }: Props) {
  const preview = previewOf(file)
  const [state, setState] = useState<State>({ is: 'reading' })
  const [notShown, setNotShown] = useState(false)

  const read = useEffectEvent(() => file.read!(preview!.type))
  const lineFor = useEffectEvent(failedInWords)
  const canRead = !!file.read && !file.isAnother && isShownHere(file)
  useEffect(() => {
    if (!canRead) return
    let gone = false
    read().then(
      (blob) => gone || setState({ is: 'here', blob }),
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
  if (!preview) return card('No preview for this file type', readElsewhere)
  if (!isShownHere(file)) return card('Too large to be shown here', readElsewhere)
  if (state.is === 'not read') return card(state.line)
  if (notShown) return card(preview.kind === 'pdf' ? "Can't show this PDF" : "Can't show this image", readElsewhere)
  if (state.is === 'reading')
    return (
      <p className="preview-loading" role="status">
        <Spinner size={24} /> Loading {file.name}…
      </p>
    )
  const onFailed = () => {
    setNotShown(true)
    onNotWhole()
  }
  return (
    <>
      <Drawn preview={preview} blob={state.blob} name={file.name} onFailed={onFailed} onEnd={onEnd} onNotWhole={onNotWhole} />
      {notWhole && (
        <div className="preview-not-whole">
          <p className="note">Not all of it can be shown here. {readElsewhere}</p>
          {children}
        </div>
      )}
    </>
  )
}

const readElsewhere = 'Download it and read it outside this app.'

// The reader asked for this document, and may have to wait for it: the keyboard then goes on in what scrolls
function takeFocus(scroller: HTMLElement | null | undefined) {
  if (scroller && document.activeElement === scroller.closest('.document')) scroller.focus({ preventScroll: true })
}

// Says that the end of what is drawn was in sight, once it is painted
function useEnd(scroller: RefObject<HTMLElement | null>, drawn: RefObject<HTMLElement | null>, isPainted: boolean, onEnd: () => void) {
  const ended = useEffectEvent(onEnd)
  useEffect(() => {
    if (!isPainted) return
    takeFocus(scroller.current)
    const watching = watchEnd(scroller.current!, drawn.current!, () => ended())
    return watching.disconnect
  }, [isPainted, scroller, drawn])
}

function Card({ file, title, text, children }: { file: ShownFile; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="preview-card">
      <FileTile file={file} size={72} />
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

type DrawnProps = Seen & { preview: Preview; blob: Blob; name: string; onFailed: () => void }

function Drawn({ preview, ...props }: DrawnProps) {
  if (preview.kind === 'pdf') return <Pdf {...props} />
  if (preview.kind === 'image') return <Picture {...props} />
  return <Text {...props} />
}

function Pdf({ blob, name, onFailed, onEnd, onNotWhole }: Omit<DrawnProps, 'preview'>) {
  const host = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)
  const failed = useEffectEvent(onFailed)
  const ended = useEffectEvent(onEnd)
  const notWhole = useEffectEvent(onNotWhole)

  useEffect(() => {
    let close: (() => void) | undefined
    let gone = false
    const show = async () => {
      try {
        const bytes = new Uint8Array(await blob.arrayBuffer())
        if (gone) return
        const view = renderPdf(host.current!, bytes, name, { onEnd: () => ended(), onNotWhole: () => notWhole() })
        close = view.close
        await view.done
        if (!gone) setShown(true)
      } catch (e) {
        if (gone) return
        console.warn(`${name} cannot be shown`, e)
        failed()
      }
    }
    show()
    return () => {
      gone = true
      close?.()
    }
  }, [blob, name])
  useEffect(() => {
    if (shown) takeFocus(host.current!.querySelector<HTMLElement>('.preview-pdf-pages'))
  }, [shown])

  return (
    <>
      {!shown && (
        <p className="preview-loading" role="status">
          <Spinner size={24} /> Loading PDF…
        </p>
      )}
      <div className="preview-host" ref={host} hidden={!shown} />
    </>
  )
}

function Picture({ blob, name, onFailed, onEnd }: Omit<DrawnProps, 'preview'>) {
  const around = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLImageElement>(null)
  const [loaded, setLoaded] = useState(false)
  useEnd(around, picture, loaded, onEnd)
  useEffect(() => {
    const url = URL.createObjectURL(blob)
    picture.current!.src = url
    return () => URL.revokeObjectURL(url)
  }, [blob])

  return (
    <div className="preview-image" ref={around} tabIndex={0} role="region" aria-label={`The picture ${name}`}>
      <img ref={picture} alt={name} onLoad={() => setLoaded(true)} onError={onFailed} />
    </div>
  )
}

function Text({ blob, name, onEnd, onNotWhole }: Omit<DrawnProps, 'preview'>) {
  const scroller = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLPreElement>(null)
  const [shown, setShown] = useState<ReturnType<typeof textToShow>>()
  useEffect(() => {
    let gone = false
    blob.arrayBuffer().then((bytes) => gone || setShown(textToShow(new Uint8Array(bytes))))
    return () => {
      gone = true
    }
  }, [blob])

  const cut = useEffectEvent(onNotWhole)
  useEffect(() => {
    if (shown?.cut) cut()
  }, [shown])
  useEnd(scroller, text, !!shown, onEnd)

  return (
    <div className="preview-text" ref={scroller} tabIndex={0} role="region" aria-label={`Contents of ${name}`}>
      <pre dir="auto" ref={text}>{shown?.text}</pre>
      {shown?.cut && (
        <p className="note">
          <Icon name="error" size={18} /> Only the first 2 MB are shown.
        </p>
      )}
    </div>
  )
}
