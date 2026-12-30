import { getRegistrationParams, type YouAuthorizationParams } from '@homebase-id/js-lib/auth'
import { appDefinition } from '../appDefinition'
import { isIdentity } from '../envelope/identity'

// Below the folder the app is served from: "/", unless it was built with another (vite build --base)
export const FINALIZE_PATH = `${import.meta.env.BASE_URL}auth/finalize`

// What the identity is asked at sign-in, and for its consent the first time. "origin" and "host" are where this app runs
export function installRequest(eccPublicKey: CryptoKey, origin: string, host: string): Promise<YouAuthorizationParams> {
  return getRegistrationParams(
    `${origin}${FINALIZE_PATH}`,
    appDefinition.name,
    appDefinition.id,
    appDefinition.slug,
    appDefinition.permissionKeys,
    undefined, // circle permission keys
    appDefinition.drives,
    undefined, // circle drives
    undefined, // circles that are there already
    eccPublicKey,
    host,
    undefined, // client name: js-lib names the browser
    undefined, // state
    appDefinition.circles,
    true, // the app's zero-knowledge key: it opens the app's copy of the signing key
  )
}

// What somebody types for an identity: a domain name, perhaps with https:// in front or a path behind
export function identityOf(typed: string): string {
  return typed
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[/?#].*$/, '')
}

// A Homebase identity's name whose last label starts with a letter: not an IP address, which is all digits there
export function isDomainName(text: string): boolean {
  return isIdentity(text) && /\.[a-z][^.]*$/.test(text)
}

// The app's page in the owner console, where the owner gives it the signing key
export function appPageUrl(identity: string): string {
  return `https://${identity}/owner/apps/${appDefinition.id.replace(/-/g, '')}`
}
