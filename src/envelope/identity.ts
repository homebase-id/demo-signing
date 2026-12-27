// SPEC.md, "An identity": these rules and no others
export function isIdentity(text: string): boolean {
  if (text.length < 3 || text.length > 255 || !/^[a-z0-9.-]+$/.test(text)) return false

  const labels = text.split('.')
  return (
    labels.length >= 2 &&
    labels.length <= 126 &&
    labels.every((label) => label.length >= 1 && label.length <= 63 && !label.startsWith('-') && !label.endsWith('-'))
  )
}
