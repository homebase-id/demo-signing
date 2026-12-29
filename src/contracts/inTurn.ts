let last: Promise<unknown> = Promise.resolve()

// One after the other, also when the one before failed: what reads or changes the contracts in this page never runs twice
// at once
export function inTurn<Done>(work: () => Promise<Done>): Promise<Done> {
  const done = last.then(work)
  last = done.catch(() => {})
  return done
}
