// The message says why, in words an app can show
export class EnvelopeRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EnvelopeRefused'
  }
}
