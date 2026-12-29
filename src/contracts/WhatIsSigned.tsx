import { timeInWords } from './deadline'
import { takesEffect } from './signAndSend'

type Props = { deadline?: string; signers: string[]; documents: number }

// The title is in the question itself
export const WhatIsSigned = ({ deadline, signers, documents }: Props) => (
  <>
    <ul className="what-is-signed">
      <li>Documents: {documents}</li>
      <li>Deadline: {deadline ? timeInWords(deadline) : 'none'}</li>
      <li>Who signs: {signers.join(', ')}</li>
    </ul>
    <p>{takesEffect}</p>
  </>
)
