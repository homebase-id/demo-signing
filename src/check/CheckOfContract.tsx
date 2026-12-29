import { Result } from './CheckPanel'
import { fileAnswerInWords, type ContractCheck, type FileAnswer } from './checkContract'

// No colour while a file is not read yet
const answerClass = (answer: FileAnswer) => (answer === 'waiting' ? undefined : answer === 'held' ? 'good' : 'bad')

export function CheckOfContract({ check }: { check: ContractCheck }) {
  return (
    <>
      <ul>
        {check.files.map((file, i) => (
          <li key={i}>
            <span className="who">{file.name}</span> <span className={answerClass(file.answer)}>{fileAnswerInWords(file.answer)}</span>
          </li>
        ))}
      </ul>
      {check.envelope && <Result result={check.envelope} />}
    </>
  )
}
