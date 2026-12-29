// To the device, as the browser saves a download
export function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // The browser may still be reading it
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
