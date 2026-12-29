import { timeInWords } from './deadline'

type Props = { deadline?: string; signers: string[]; documents: number }

// In the question before a signature: what it covers beside the title, which the question names itself
export const WhatIsSigned = ({ deadline, signers, documents }: Props) => (
  <ul className="what-is-signed">
    <li>Documents: {documents}</li>
    <li>Deadline: {deadline ? timeInWords(deadline) : 'none'}</li>
    <li>Who signs: {signers.join(', ')}</li>
  </ul>
)
