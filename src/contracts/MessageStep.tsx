import { maxMessage } from '../files/contractFile'
import { lastDay } from './deadline'
import type { Draft } from './draft'

type Props = Pick<Draft, 'message' | 'day'> & {
  onChange: (change: Partial<Pick<Draft, 'message' | 'day'>>) => void
  cancel?: { title: string; message: string; onChange: (message: string) => void } // of the contract that is replaced
}

export function MessageStep({ message, day, onChange, cancel }: Props) {
  return (
    <>
      <div className="field">
        <label htmlFor="message">Message to them (optional)</label>
        <textarea id="message" rows={5} maxLength={maxMessage} value={message} onChange={(e) => onChange({ message: e.target.value })} />
      </div>
      <div className="field">
        <label htmlFor="deadline">Sign by the end of (optional)</label>
        <input id="deadline" type="date" max={lastDay} value={day} onChange={(e) => onChange({ day: e.target.value })} />
      </div>
      {cancel && (
        <div className="field">
          <label htmlFor="cancel-message">
            Message with the cancelling of <bdi>{cancel.title}</bdi> (optional)
          </label>
          <textarea id="cancel-message" rows={3} maxLength={maxMessage} value={cancel.message} onChange={(e) => cancel.onChange(e.target.value)} />
        </div>
      )}
    </>
  )
}
