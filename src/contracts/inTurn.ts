// One after the other, also when the one before failed
export function turns(): <Done>(work: () => Promise<Done>) => Promise<Done> {
  let last: Promise<unknown> = Promise.resolve()
  return (work) => {
    const done = last.then(work)
    last = done.catch(() => {})
    return done
  }
}

// What reads or changes the contracts in this page never runs twice at once
export const inTurn = turns()
