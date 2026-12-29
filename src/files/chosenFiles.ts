import { isPlainLine, oneLine } from '../people/name'

export const maxFiles = 5
export const maxBytesTogether = 500 * 1024 * 1024

export interface Chosen {
  name: string
  size: number
}

export function whyNotThese(files: Chosen[]): string | undefined {
  if (files.length > maxFiles) return `These are ${files.length} files. One contract takes ${maxFiles} at most.`

  const together = files.reduce((sum, file) => sum + file.size, 0)
  if (together > maxBytesTogether)
    return `These files are more than ${sizeInWords(maxBytesTogether)} together. One contract takes no more.`

  const names = files.map((file) => file.name)
  const unseen = names.find((name) => !isPlainLine(name))
  if (unseen !== undefined) return `The name of ${oneLine(unseen)} holds characters that cannot be seen. Rename the file and choose it again.`
  const twice = namedTwice(names)
  if (twice !== undefined) return `Two of these files are named ${twice}. In one contract every file needs a name of its own.`

  return undefined
}

// A name that two of them have, as it is read
export function namedTwice(names: string[]): string | undefined {
  const read = names.map((name) => name.normalize('NFC').replace(/\s+/g, ' ').trim())
  return read.find((name, i) => read.indexOf(name) < i)
}

export function sizeInWords(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`
  if (bytes < 1024 * 1024) return `${oneDecimal(bytes / 1024)} kB`
  return `${oneDecimal(bytes / (1024 * 1024))} MB`
}

// Cut, not rounded: a file just under a limit is never shown as the limit
const oneDecimal = (number: number) => String(Math.floor(number * 10) / 10)
