import { canonicalJson, canonicalJsonBytes, checkIntact, contentFromBytes, contentMatches, createEnvelope, signEnvelope, type Envelope, type SignedEnvelope, type Signer } from '../envelope'
import { oneLine } from '../people/name'

// A signature that is taken back is an envelope of its own, by the same format: whoever withdrew can prove it, and nobody can make one
// up for them. What it is about is the contract's envelope, which is the same one whoever has signed it

const withdrawalType = 'withdrawal'
const contentName = 'Envelope' // its one content is the canonical JSON of that

const about = ({ AdditionalInfo: { contractId, organizer } = {} }: Envelope) => ({ contractId, organizer })

export async function makeWithdrawal(contract: Envelope, signer: Signer): Promise<SignedEnvelope> {
  const contents = [await contentFromBytes(contentName, canonicalJsonBytes(contract))]
  return signEnvelope(createEnvelope({ type: withdrawalType, contents, signers: [signer.identity], additionalInfo: about(contract), time: signer.time }), signer)
}

// Why it does not take back what somebody signed of this contract, as the end of a sentence. None when it does, if the key is theirs
export async function whyNotWithdrawn(withdrawal: SignedEnvelope, who: string, contract: Envelope): Promise<string | undefined> {
  const { Envelope: { Contents: contents, TimeStamp: time, ...rest }, Signatures: signatures, NotariusPublicus: closures } = withdrawal
  const whole = { Version: 1, EnvelopeType: withdrawalType, TimeStamp: time, Signers: [who], AdditionalInfo: about(contract) }
  const isOfThis = canonicalJson({ ...rest, TimeStamp: time }) === canonicalJson(whole) && contents.length === 1 && contents[0].Name === contentName
  if (!isOfThis || !(await contentMatches(contents[0], canonicalJsonBytes(contract)))) return 'the withdrawal in it is not one of theirs from this contract'
  if (closures.length || signatures.some((one) => one.Role !== undefined)) return 'the withdrawal in it is not one this app understands'
  const { complete, problem } = await checkIntact(withdrawal)
  return complete ? undefined : oneLine(problem ?? 'nobody has signed the withdrawal in it')
}
