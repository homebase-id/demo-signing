import { readTime } from '../envelope/time'
import type { Contract } from '../files/contractFile'
import { isFromTheFuture, type OpenedContract } from './openContract'

// By the envelope, and by the organizer's word beside it when somebody withdrew, and when it was last reminded and cancelled. Nothing is stored for it
export interface Happened {
  what: 'sent' | 'signed' | 'signed again' | 'withdrawn' | 'closed' | 'reminded' | 'cancelled'
  who: string
  time: string
  isTimeWrong?: boolean // of a signature or the closing: it is by the clock of who made it
}

export function historyOf(
  { from, withdrawn = {}, reminded, cancelled }: Pick<Contract, 'from' | 'withdrawn' | 'reminded' | 'cancelled'>,
  { envelope, signers, known: { closed } }: Pick<OpenedContract, 'envelope' | 'signers'> & { known: Pick<OpenedContract['known'], 'closed'> },
): Happened[] {
  const all: Happened[] = [
    ...(envelope ? [{ what: 'sent' as const, who: from, time: envelope.Envelope.TimeStamp }] : []),
    ...Object.entries(withdrawn).map(([who, time]) => ({ what: 'withdrawn' as const, who, time })),
    ...signers.flatMap(({ identity, signedAt, isTimeWrong, signature }) =>
      signedAt && signature === 'theirs' ? [{ what: withdrawn[identity] ? ('signed again' as const) : ('signed' as const), who: identity, time: signedAt, ...(isTimeWrong && { isTimeWrong }) }] : [],
    ),
    ...(closed?.is === 'theirs' ? [{ what: 'closed' as const, who: from, time: closed.time, ...(isFromTheFuture(closed.time) && { isTimeWrong: true }) }] : []),
    ...(reminded ? [{ what: 'reminded' as const, who: from, time: reminded }] : []),
    ...(cancelled ? [{ what: 'cancelled' as const, who: from, time: cancelled.time }] : []),
  ]
  // What has one time stays in the order above: an organizer signs in the second in which they send
  return all.sort((a, b) => (readTime(a.time) ?? 0) - (readTime(b.time) ?? 0))
}
