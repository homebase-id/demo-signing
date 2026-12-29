import { isValidSlug } from '@homebase-id/js-lib/helpers'
import { describe, expect, it } from 'vitest'
import { appPageUrl, identityOf, installRequest, isDomainName } from './installRequest'

describe("the app's install request", () => {
  it('asks to sign documents, to read connections and to send to them, for its own drive, Private and requiring payload hashes, and for its own circle, and nothing else', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-384' }, true, ['deriveKey', 'deriveBits'])

    const request = await installRequest(pair.publicKey, 'https://dev.dotyou.cloud:3010', 'dev.dotyou.cloud:3010')
    const { fn: clientName, d: drives, ac: circles, ...permissionRequest } = JSON.parse(request.permission_request)

    expect(permissionRequest).toEqual({
      n: 'Signing demo',
      appId: 'c8f1d2a4-6b3e-4f5a-9d7c-2e1f0a9b8c7d',
      as: 'signing-demo',
      p: '1010,10,210',
      return: 'backend-will-decide',
      o: 'dev.dotyou.cloud:3010',
    })
    // 3 is read and write; sm is the sharing model, ph says that the drive requires payload hashes
    expect(JSON.parse(drives)).toEqual([
      {
        a: '7221a4fde6ed4ca59a5a9ba3ae24de33',
        t: '2f058abdb8b24bde80ef5e21a521f2ed',
        n: 'Signed files',
        d: 'The files you signed with the Signing demo, each with its signed envelope',
        p: 3,
        ds: 'signed-files',
        ts: 'signed-files',
        sm: 'private',
        ph: true,
      },
    ])
    // Every connection joins it when it connects, and may write to the app's drive (2): no reading, no permission of its own
    expect(JSON.parse(circles)).toEqual([
      {
        s: 'signing',
        n: 'Signing demo',
        d: 'Your connections. They can send you a contract to sign',
        g: [{ a: '7221a4fde6ed4ca59a5a9ba3ae24de33', t: '2f058abdb8b24bde80ef5e21a521f2ed', p: 2 }],
        o: 'connect',
      },
    ])
    // The identity refuses a slug that is not valid, and makes none up
    for (const slug of ['signed-files', 'signing']) expect(isValidSlug(slug)).toBe(true)
    expect(clientName).toBe(request.client_info)

    const { public_key: publicKey, client_info: clientInfo, ...rest } = request
    expect(rest).toEqual({
      client_id: 'c8f1d2a4-6b3e-4f5a-9d7c-2e1f0a9b8c7d',
      client_type: 'app',
      permission_request: request.permission_request,
      state: '',
      redirect_uri: 'https://dev.dotyou.cloud:3010/auth/finalize',
      cipher: 'aes-gcm',
      zk_app_key: '1', // the app's zero-knowledge key, which opens its copy of the signing key
    })
    expect(clientInfo.length).toBeGreaterThan(0)
    expect(JSON.parse(atob(publicKey))).toMatchObject({ kty: 'EC', crv: 'P-384' })
  })
})

describe('an identity as it is typed', () => {
  it.each([
    ['frodo.dotyou.cloud', 'frodo.dotyou.cloud'],
    ['  Frodo.DotYou.cloud ', 'frodo.dotyou.cloud'],
    ['https://frodo.dotyou.cloud', 'frodo.dotyou.cloud'],
    ['https://frodo.dotyou.cloud/owner/apps?x=1', 'frodo.dotyou.cloud'],
    ['frodo.dotyou.cloud/', 'frodo.dotyou.cloud'],
    ['frodo.dotyou.cloud?next=1', 'frodo.dotyou.cloud'],
  ])('%s is %s', (typed, identity) => {
    expect(identityOf(typed)).toBe(identity)
  })
})

describe('what the browser is sent to for a sign-in', () => {
  it.each(['frodo.dotyou.cloud', 'you.homebase.id', 'a.b', 'xn--din-0na.valhalla.com', '4you.example.c0m'])('may be %s', (name) => {
    expect(isDomainName(name)).toBe(true)
  })

  it.each([
    ['nothing', ''],
    ['one label', 'localhost'],
    ['an IP address', '127.0.0.1'],
    ['a last label that starts with a digit', 'frodo.dotyou.1cloud'],
    ['a port', 'frodo.dotyou.cloud:8443'],
    ['a user name', 'sam@frodo.dotyou.cloud'],
    ['a space', 'frodo dotyou.cloud'],
    ['a backslash', 'frodo.dotyou.cloud\\evil.example'],
    ['an underscore', 'frodo_baggins.dotyou.cloud'],
    ['a letter outside ASCII', 'fr\u00f8do.dotyou.cloud'],
    ['an empty label', 'frodo..cloud'],
    ['a dot at the end', 'frodo.dotyou.cloud.'],
    ['another scheme left in front', 'javascript:alert(1)'],
  ])('is not %s', (_, name) => {
    expect(isDomainName(identityOf(name))).toBe(false)
  })
})

describe("the app's page in the owner console", () => {
  it('is on the identity, by the app id without its hyphens', () => {
    expect(appPageUrl('frodo.dotyou.cloud')).toBe('https://frodo.dotyou.cloud/owner/apps/c8f1d2a46b3e4f5a9d7c2e1f0a9b8c7d')
  })
})
