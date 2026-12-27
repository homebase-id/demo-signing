// What became of getting the app's signing key: a kind, for the screen to put in words
export type SigningKeyLoad<Key> =
  | { is: 'here'; key: Key }
  | { is: 'not given' } // the app has no copy of the key: it signs nothing
  | { is: 'signed out' } // the identity no longer takes the sign-in, or the sign-in kept is no longer theirs
  | { is: 'not reached' } // the identity did not answer, or answered that its server failed
  | { is: 'not opened' } // the app has a copy this device cannot open, or anything else

// js-lib's request has no time limit of its own, and this is the request that finds a sign-in that has ended
export const answerLimit = 15_000
const noAnswer = Symbol('no answer')

// getKey gives the key, nothing when the app has no copy, and throws otherwise: js-lib's getAppSigningKey.
// isStillTheirs says whether the sign-in the key was got with is the one the screen shows
export async function loadSigningKey<Key>(
  getKey: () => Promise<Key | undefined>,
  isStillTheirs: () => boolean,
): Promise<SigningKeyLoad<Key>> {
  try {
    const tooLate = new Promise<typeof noAnswer>((resolve) => setTimeout(() => resolve(noAnswer), answerLimit))
    const key = await Promise.race([getKey(), tooLate])
    if (key === noAnswer) return { is: 'not reached' }
    // Another tab signed in as somebody else: the key is theirs, and must not sign in this one's name
    if (!isStillTheirs()) return { is: 'signed out' }
    return key ? { is: 'here', key } : { is: 'not given' }
  } catch (e) {
    // What went wrong is written for developers: it goes to the console, not to the owner
    console.error(e)

    const { isAxiosError, response } = (e ?? {}) as { isAxiosError?: boolean; response?: { status?: number } }
    const status = response?.status
    if (status === 401 || status === 403) return { is: 'signed out' }
    // No answer, or the identity's server failing: neither is about the key
    if ((isAxiosError && !response) || (status !== undefined && status >= 500)) return { is: 'not reached' }
    return { is: 'not opened' }
  }
}
