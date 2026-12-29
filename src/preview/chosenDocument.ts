import { oneLine } from '../people/name'
import type { ShownFile } from './DocumentView'

// Another file is another document, also one of the same name
const keys = new WeakMap<File, string>()
const keyOf = (file: File): string => {
  if (!keys.has(file)) keys.set(file, crypto.randomUUID())
  return keys.get(file)!
}

// A file chosen on this device, as those who are sent it will see it
export const chosenDocument = (file: File): ShownFile => ({
  key: keyOf(file),
  name: oneLine(file.name),
  size: file.size,
  type: file.type,
  read: async () => file,
})
