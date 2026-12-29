import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { sizeInWords } from '../files/chosenFiles'
import { Icon, Spinner } from '../ui/Icon'
import { FileTile } from './FileTile'
import { maxShownBytes, previewOf, textToShow, type Preview } from './previewKind'
import { renderPdf } from './renderPdf'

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

type Props = {
  file: ShownFile
  failedInWords: (error: unknown) => string | undefined // none when the sign-in is over
  children?: ReactNode // what else can be done with it: under a card that says why it is not shown
}

type State = { is: 'reading' } | { is: 'here'; blob: Blob } | { is: 'not read'; line: string }

// Mounted for one document, by its key. The document fills the place it is given
export function DocumentView({ file, failedInWords, children }: Props) {
  const preview = previewOf(file)
  const tooLarge = file.size > maxShownBytes
  const [state, setState] = useState<State>({ is: 'reading' })
  const [notShown, setNotShown] = useState(false)

  const read = useEffectEvent(() => file.read!(preview!.type))
  const lineFor = useEffectEvent(failedInWords)
  const canRead = !!file.read && !file.isAnother && !!preview && !tooLarge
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
  if (!preview) return card('No preview for this file type', 'Download it to read it.')
  if (tooLarge) return card('Too large to be shown here', 'Download it to read it.')
  if (state.is === 'not read') return card(state.line)
  if (notShown) return card(preview.kind === 'pdf' ? "Can't show this PDF" : "Can't show this image", 'Download it to read it.')
  if (state.is === 'reading')
    return (
      <p className="preview-loading" role="status">
        <Spinner size={24} /> Loading {file.name}…
      </p>
    )
  return <Drawn preview={preview} blob={state.blob} name={file.name} onFailed={() => setNotShown(true)} />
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

type DrawnProps = { preview: Preview; blob: Blob; name: string; onFailed: () => void }

function Drawn({ preview, ...props }: DrawnProps) {
  if (preview.kind === 'pdf') return <Pdf {...props} />
  if (preview.kind === 'image') return <Picture {...props} />
  return <Text {...props} />
}

function Pdf({ blob, name, onFailed }: Omit<DrawnProps, 'preview'>) {
  const host = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)
  const failed = useEffectEvent(onFailed)

  useEffect(() => {
    let close: (() => void) | undefined
    let gone = false
    const show = async () => {
      try {
        const bytes = new Uint8Array(await blob.arrayBuffer())
        if (gone) return
        const view = renderPdf(host.current!, bytes, name)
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

function Picture({ blob, name, onFailed }: Omit<DrawnProps, 'preview'>) {
  const picture = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(blob)
    picture.current!.src = url
    return () => URL.revokeObjectURL(url)
  }, [blob])

  return (
    <div className="preview-image">
      <img ref={picture} alt={name} onError={onFailed} />
    </div>
  )
}

function Text({ blob, name }: Omit<DrawnProps, 'preview'>) {
  const [shown, setShown] = useState<ReturnType<typeof textToShow>>()
  useEffect(() => {
    let gone = false
    blob.arrayBuffer().then((bytes) => gone || setShown(textToShow(new Uint8Array(bytes))))
    return () => {
      gone = true
    }
  }, [blob])

  return (
    <div className="preview-text" tabIndex={0} role="region" aria-label={`Contents of ${name}`}>
      <pre dir="auto">{shown?.text}</pre>
      {shown?.cut && (
        <p className="note">
          <Icon name="error" size={18} /> Only the first 2 MB are shown. Download the file to read all of it.
        </p>
      )}
    </div>
  )
}
