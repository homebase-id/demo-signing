// What one signing takes: the payloads of one uploaded file, whose encrypted copy this tab holds in memory once
export const maxFiles = 5
export const maxBytesTogether = 500 * 1024 * 1024

export interface Chosen {
  name: string
  size: number
}

// Why these files cannot be signed together, as a line for the person; nothing when they can
export function whyNotThese(files: Chosen[]): string | undefined {
  if (files.length > maxFiles) return `These are ${files.length} files. One signing takes ${maxFiles} at most.`

  const together = files.reduce((sum, file) => sum + file.size, 0)
  if (together > maxBytesTogether)
    return `These files are more than ${sizeInWords(maxBytesTogether)} together. One signing takes no more.`

  // The envelope names each content by the name of its file
  const twice = files.find((file, i) => files.findIndex((other) => other.name === file.name) < i)
  if (twice) return `Two of these files are named ${twice.name}. In one signing every file needs a name of its own.`

  return undefined
}

export function sizeInWords(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`
  if (bytes < 1024 * 1024) return `${oneDecimal(bytes / 1024)} kB`
  return `${oneDecimal(bytes / (1024 * 1024))} MB`
}

// Cut, not rounded: a file just under a limit is never shown as the limit
const oneDecimal = (number: number) => String(Math.floor(number * 10) / 10)
