export interface SourceEditorProps {
  value: string
  onChange: (value: string) => void
}

/** Presentational raw-Markdown source editor. */
export function SourceEditor({ value, onChange }: SourceEditorProps) {
  return (
    <textarea
      value={value}
      className="doc-source-view"
      spellCheck={false}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}
