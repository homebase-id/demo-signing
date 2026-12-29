import { readTime } from '../envelope/time'
import type { Contract } from '../files/contractFile'
import type { OpenedContract } from './openContract'

// What happened to a contract, as it says itself: the envelope when it was made and who signed when,
// once their identity has said that the signature is theirs, the organizer's word
// beside it when it was last reminded and cancelled. Nothing is stored for it
export interface Happened {
  what: 'sent' | 'signed' | 'reminded' | 'cancelled'
  who: string
  time: string
  isTimeWrong?: boolean // of a signature: it is by the signer's own clock
}

export function historyOf(
  { from, reminded, cancelled }: Pick<Contract, 'from' | 'reminded' | 'cancelled'>,
  { envelope, signers }: Pick<OpenedContract, 'envelope' | 'signers'>,
): Happened[] {
  const all: Happened[] = [
    ...(envelope ? [{ what: 'sent' as const, who: from, time: envelope.Envelope.TimeStamp }] : []),
    ...signers.flatMap(({ identity, signedAt, isTimeWrong, signature }) =>
      signedAt && signature === 'theirs' ? [{ what: 'signed' as const, who: identity, time: signedAt, ...(isTimeWrong && { isTimeWrong }) }] : [],
    ),
    ...(reminded ? [{ what: 'reminded' as const, who: from, time: reminded }] : []),
    ...(cancelled ? [{ what: 'cancelled' as const, who: from, time: cancelled.time }] : []),
  ]
  // What has one time stays in the order above: an organizer signs in the second in which they send
  return all.sort((a, b) => (readTime(a.time) ?? 0) - (readTime(b.time) ?? 0))
}
