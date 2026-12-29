import { h, showPages, type PagesView, type Shown } from './pagesView'
import type { Size } from './canvas'
import { whatShinesThrough } from './readPicture'
import { readableWidth, type Noted } from './viewed'

function pixelsOf(picture: HTMLImageElement, { width, height }: Size): Uint8ClampedArray {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const drawn = canvas.getContext('2d', { willReadFrequently: true })!
  drawn.drawImage(picture, 0, 0)
  return drawn.getImageData(0, 0, width, height).data
}

// A picture is shown as a PDF of one page: at the width there is, and larger when the reader wants
export function renderPicture(host: HTMLElement, { blob, hasAlpha }: { blob: Blob; hasAlpha: boolean }, name: string, note: (what: Noted) => void): Shown {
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
    const page = { element: picture, isShown: () => true, readableWidth: () => readableWidth.picture(width, window.devicePixelRatio || 1), ownWidth: width }
    const why = hasAlpha ? whatShinesThrough({ width, height }, () => pixelsOf(picture, { width, height })) : undefined
    view = showPages(host, `The picture ${name}`, [page], 'width', note)
    if (why) note({ is: 'not whole', why })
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
