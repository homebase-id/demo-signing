import type { PagesView, Shown } from './pagesView'
import { h, showPages } from './pagesView'
import { readableWidth, theEnd, type Noted } from './viewed'

// A picture is shown as a PDF of one page: at the width there is, and larger when the reader wants
export function renderPicture(host: HTMLElement, blob: Blob, name: string, note: (what: Noted) => void): Shown {
  const url = URL.createObjectURL(blob)
  let view: PagesView | undefined
  let closed = false

  const show = async () => {
    const picture = h('img', 'preview-page')
    picture.alt = name
    picture.src = url
    await picture.decode()
    if (closed) return undefined
    const { naturalWidth: width, naturalHeight: height } = picture
    picture.style.setProperty('--ratio', String(width / height))
    const page = { element: picture, parts: theEnd, isShown: () => true, readableWidth: () => readableWidth.picture(width, window.devicePixelRatio || 1), ownWidth: width }
    view = showPages(host, `The picture ${name}`, [page], 'width', note)
    return view
  }

  return {
    done: show(),
    close: () => {
      closed = true
      view?.close()
      URL.revokeObjectURL(url)
    },
  }
}
