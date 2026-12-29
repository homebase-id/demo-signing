// Everybody is asked once, however often it is wanted to know: for as long as what this gives is used
export function once<Answered>(ask: (who: string) => Promise<Answered>): (who: string) => Promise<Answered> {
  const asked = new Map<string, Promise<Answered>>()
  return (who) => asked.get(who) ?? asked.set(who, ask(who)).get(who)!
}
