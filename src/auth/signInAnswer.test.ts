import { describe, expect, it } from 'vitest'
import { readSignInAnswer } from './signInAnswer'

describe('what the identity sends the browser back with', () => {
  it('is read from the query of the address', () => {
    expect(readSignInAnswer('?identity=frodo.dotyou.cloud&public_key=eyJrdHkiOiJFQyJ9&salt=c2FsdA%3D%3D&state=')).toEqual({
      is: 'given',
      identity: 'frodo.dotyou.cloud',
      publicKey: 'eyJrdHkiOiJFQyJ9',
      salt: 'c2FsdA==',
    })
  })

  it.each([
    ['the person said no', '?error=cancelled-by-user&state='],
    ['nothing', ''],
    ['no identity', '?public_key=a&salt=b'],
    ['no public key', '?identity=frodo.dotyou.cloud&salt=b'],
    ['no salt', '?identity=frodo.dotyou.cloud&public_key=a'],
    ['an empty salt', '?identity=frodo.dotyou.cloud&public_key=a&salt='],
    // the identity is the host that is asked next
    ['an identity with a path and a query', '?identity=evil.example%2Fx%3F&public_key=a&salt=b'],
    ['an identity that is an IP address', '?identity=127.0.0.1&public_key=a&salt=b'],
    ['an identity with a port', '?identity=frodo.dotyou.cloud%3A8443&public_key=a&salt=b'],
    ['an identity in capitals', '?identity=FRODO.dotyou.cloud&public_key=a&salt=b'],
  ])('is a cancelled sign-in when %s', (_, search) => {
    expect(readSignInAnswer(search)).toEqual({ is: 'cancelled' })
  })

  // The codes of odin-core's YouAuthDefaults
  it.each(['invalid-request', 'app-revoked', 'access-denied', 'server-error'])('is a refusal with its code: %s', (code) => {
    expect(readSignInAnswer(`?error=${code}&state=`)).toEqual({ is: 'refused', code })
  })

  it('keeps what the identity says about a refusal, for the console', () => {
    expect(readSignInAnswer('?error=invalid-request&error_description=The%20app%20slug%20is%20taken&state=')).toEqual({
      is: 'refused',
      code: 'invalid-request',
      description: 'The app slug is taken',
    })
  })

  it('is a refusal even when an answer comes with it', () => {
    expect(readSignInAnswer('?error=access-denied&identity=frodo.dotyou.cloud&public_key=a&salt=b').is).toBe('refused')
  })

  it.each([
    ['words', '?error=Your%20account%20is%20locked.%20Call%20555-0100'],
    ['a link', '?error=https%3A%2F%2Fevil.example'],
    ['capitals', '?error=ACCESS-DENIED'],
    ['nothing', '?error='],
    ['a very long code', `?error=${'a'.repeat(41)}`],
  ])('does not show %s as a code', (_, search) => {
    expect(readSignInAnswer(search)).toMatchObject({ is: 'refused', code: 'unknown' })
  })
})
