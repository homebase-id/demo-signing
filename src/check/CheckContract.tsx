import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { useState } from 'react'
import { clientFor } from '../auth/auth'
import type { OpenedContract } from '../contracts/openContract'
import { isInEffect } from '../contracts/standing'
import type { Contract } from '../files/contractFile'
import { contractReader } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { Button } from '../ui/Button'
import { checkContract, type ContractCheck } from './checkContract'
import { CheckOfContract } from './CheckOfContract'

type Props = { contract: Contract; opened: OpenedContract; identity: string; onSignInEnded: () => void }

export function CheckContract({ contract, opened, identity, onSignInEnded }: Props) {
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState<{ check: ContractCheck; of: string } | { failed: string }>()

  const check = async () => {
    setBusy(true)
    setShown(undefined)
    const show = (check: ContractCheck) => setShown({ check, of: contract.versionTag })
    try {
      show(await checkContract(opened, contractReader(clientFor(identity), contract, opened.documents), getPublicSigningKey, show))
    } catch (e) {
      const failed = failureToShow('Could not check this contract', identity, e, onSignInEnded)
      if (failed) setShown({ failed })
    }
    setBusy(false)
  }

  return (
    <>
      <p className="note">
        Compares the documents with what was signed
        {isInEffect(opened.known) ? '. Whose the signatures are was confirmed when it took effect.' : ', and asks the identity of everybody who signed whether the key is theirs.'}
      </p>
      <Button kind="outlined" icon="verified" busy={busy} busyLabel="Checking…" onClick={check}>
        Check the signatures
      </Button>
      <div className="result" aria-live="polite">
        {shown && 'failed' in shown && <p className="bad">{shown.failed}</p>}
        {/* Of the version that was checked, and of no later one */}
        {shown && 'check' in shown && shown.of === contract.versionTag && <CheckOfContract check={shown.check} signers={opened.known.signers} />}
      </div>
    </>
  )
}
