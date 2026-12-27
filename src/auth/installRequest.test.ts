import { describe, expect, it } from 'vitest'
import { appDefinition } from '../appDefinition'
import { appPageUrl, identityOf, installRequest } from './installRequest'

describe("the app's install request", () => {
  it('asks for the permission to sign documents and nothing else: no drive, no circle', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-384' }, true, ['deriveKey', 'deriveBits'])

    const request = await installRequest(pair.publicKey, 'https://dev.dotyou.cloud:3010', 'dev.dotyou.cloud:3010')
    const { fn: clientName, ...permissionRequest } = JSON.parse(request.permission_request)

    expect(permissionRequest).toEqual({
      n: 'Signing demo',
      appId: 'c8f1d2a4-6b3e-4f5a-9d7c-2e1f0a9b8c7d',
      as: 'signing-demo',
      p: '1010',
      d: '[]',
      return: 'backend-will-decide',
      o: 'dev.dotyou.cloud:3010',
    })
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

  it('is the whole definition of the app', () => {
    expect(appDefinition).toEqual({
      id: 'c8f1d2a4-6b3e-4f5a-9d7c-2e1f0a9b8c7d',
      name: 'Signing demo',
      slug: 'signing-demo',
      permissionKeys: [1010],
      drives: [],
    })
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

describe("the app's page in the owner console", () => {
  it('is on the identity, by the app id without its hyphens', () => {
    expect(appPageUrl('frodo.dotyou.cloud')).toBe('https://frodo.dotyou.cloud/owner/apps/c8f1d2a46b3e4f5a9d7c2e1f0a9b8c7d')
  })
})
