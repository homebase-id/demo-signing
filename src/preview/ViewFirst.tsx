import type { ReactNode } from 'react'
import { Button } from '../ui/Button'
import type { View } from './useViewing'

// What signs, once every document was viewed. Until then a button that says what is left, and goes to the next one
export const ViewFirst = ({ view, children }: { view: View; children: ReactNode }) =>
  view.left ? (
    <Button kind="tonal" onClick={view.goToNext}>
      {view.left.words}
    </Button>
  ) : (
    children
  )
