import type { PDFDocumentProxy } from 'pdfjs-dist'
// The browser's build asks for more than Node has
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { strictly } from './readPdf'

// A PDF made by hand, one object after the other from 1: the first is its catalog. A string is its body, and one with a stream
// has that beside it
type Made = string | { dict: string; stream: string }

export function pdfOf(objects: Made[]): Uint8Array<ArrayBuffer> {
  let file = '%PDF-1.7\n'
  const at: number[] = []
  objects.forEach((one, i) => {
    at.push(file.length)
    const body = typeof one === 'string' ? one : `<< ${one.dict} /Length ${one.stream.length} >>\nstream\n${one.stream}\nendstream`
    file += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const table = file.length
  file += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`
  file += `trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return Uint8Array.from(file, (letter) => letter.charCodeAt(0))
}

const says = (text: string) => `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`

// One page, with a line of text, and what is done to it: more in its catalog, on the page, among what it draws from (its own is
// from object 6 on), and in what it draws
export const onePage = ({ catalog = '', page = '', resources = '', draws = '', more = [] as Made[] }) =>
  pdfOf([
    `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> ${resources} >> ${page} >>`,
    { dict: '', stream: `${says('Sam sells his boat.')}\n${draws}` },
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...more,
  ])

export const hiddenTerm = says('Sam also gives up his garden.')

export const openedPdf = (data: Uint8Array): Promise<PDFDocumentProxy> => getDocument({ ...strictly, data, verbosity: 0 }).promise as unknown as Promise<PDFDocumentProxy>

// Pictures as far as their parts go, a character for each byte: four of data in each chunk, and a sum nobody looks at
export const pngOf = (...chunks: string[]): string => `\x89PNG\r\n\x1a\n${chunks.map((name) => `\0\0\0\x04${name}data sum`).join('')}`
export const aJpeg = '\xff\xd8\xff\xe0\0\x04ab\xff\xdb\0\x03a\xff\xda\0\x03\x01picture\xff\0picture\xff\xd0picture\xff\xd9'
