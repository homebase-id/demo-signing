import { useEffect } from 'react'
import type { Contract } from '../files/contractFile'

export type OnHold = (contract?: Contract) => void

// While it holds, the contract on the screen stays the version it is, whatever the list says behind it
export function useHold(holding: boolean, contract: Contract, onHold: OnHold) {
  useEffect(() => {
    if (!holding) return
    onHold(contract)
    return () => onHold(undefined)
  }, [holding, contract, onHold])
}
