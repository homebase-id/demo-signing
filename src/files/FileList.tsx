import { sizeInWords, type Chosen } from './chosenFiles'

export function FileList({ files }: { files: Chosen[] }) {
  return (
    <ul className="files">
      {files.map((file, i) => (
        <li key={i}>
          <span className="who">{file.name}</span>, {sizeInWords(file.size)}
        </li>
      ))}
    </ul>
  )
}
