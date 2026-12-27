import { describe, expect, it } from 'vitest'
import { readSignInAnswer } from './signInAnswer'

describe('what the identity sends the browser back with', () => {
  it('is read from the query of the address', () => {
    expect(readSignInAnswer('?identity=frodo.dotyou.cloud&public_key=eyJrdHkiOiJFQyJ9&salt=c2FsdA%3D%3D&state=')).toEqual({
      identity: 'frodo.dotyou.cloud',
      publicKey: 'eyJrdHkiOiJFQyJ9',
      salt: 'c2FsdA==',
    })
  })

  it.each([
    ['nothing', ''],
    ['an error instead', '?error=access_denied'],
    ['no identity', '?public_key=a&salt=b'],
    ['no public key', '?identity=frodo.dotyou.cloud&salt=b'],
    ['no salt', '?identity=frodo.dotyou.cloud&public_key=a'],
    ['an empty salt', '?identity=frodo.dotyou.cloud&public_key=a&salt='],
  ])('is no answer with %s', (_, search) => {
    expect(readSignInAnswer(search)).toBeUndefined()
  })
})
