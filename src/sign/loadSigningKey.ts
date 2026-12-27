// What became of getting the app's signing key: a kind, for the screen to put in words
export type SigningKeyLoad<Key> =
  | { is: 'here'; key: Key }
  | { is: 'not given' } // the app has no copy of the key: it signs nothing
  | { is: 'signed out' } // the identity no longer takes the sign-in
  | { is: 'not reached' } // the identity did not answer
  | { is: 'not opened' } // the app has a copy this device cannot open, or anything else

// getKey gives the key, nothing when the app has no copy, and throws otherwise: js-lib's getAppSigningKey
export async function loadSigningKey<Key>(getKey: () => Promise<Key | undefined>): Promise<SigningKeyLoad<Key>> {
  try {
    const key = await getKey()
    return key ? { is: 'here', key } : { is: 'not given' }
  } catch (e) {
    // What went wrong is written for developers: it goes to the console, not to the owner
    console.error(e)

    const { isAxiosError, response } = (e ?? {}) as { isAxiosError?: boolean; response?: { status?: number } }
    if (response?.status === 401 || response?.status === 403) return { is: 'signed out' }
    if (isAxiosError && !response) return { is: 'not reached' }
    return { is: 'not opened' }
  }
}
