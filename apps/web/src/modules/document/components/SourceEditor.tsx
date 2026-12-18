import clsx from 'clsx'

export interface SourceEditorProps {
  value: string
  onChange: (value: string) => void
  readOnly?: boolean
}

/** Presentational raw-Markdown source editor. */
export function SourceEditor({ value, onChange, readOnly = false }: SourceEditorProps) {
  return (
    <textarea
      value={value}
      className={clsx('doc-source-view', readOnly && 'is-readonly')}
      spellCheck={false}
      readOnly={readOnly}
      aria-readonly={readOnly}
      onChange={(event) => {
        if (!readOnly) onChange(event.target.value)
      }}
    />
  )
}
