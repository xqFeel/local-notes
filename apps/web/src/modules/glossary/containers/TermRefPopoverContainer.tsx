import { api } from '@local-notes/shared'
import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { parseGlossaryMarkdown, type GlossaryTerm } from '../lib/parseGlossary'
import '../glossary.css'

export interface TermRefAnchor {
  left: number
  top: number
  bottom: number
}

export interface TermRefPopoverProps {
  termRef: {
    sourcePath: string
    term: string
    type?: string
  }
  anchor?: TermRefAnchor
}

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; term: GlossaryTerm }
  | { status: 'missing' }
  | { status: 'error'; message: string }

/** Loads the referenced term from its source Markdown and shows description + example. */
export function TermRefPopoverContainer({ termRef, anchor }: TermRefPopoverProps) {
  const [state, setState] = useState<LoadState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    setState({ status: 'loading' })

    async function load() {
      try {
        const data = await api.get<{ content: string }>(
          `/files/content?path=${encodeURIComponent(termRef.sourcePath)}`,
        )
        if (cancelled) return
        const parsed = parseGlossaryMarkdown(data.content, termRef.sourcePath)
        const candidates = parsed.groups
          .flatMap((group) => group.terms)
          .filter((term) => term.term === termRef.term)
        const matched =
          (termRef.type
            ? candidates.find((term) => term.type === termRef.type)
            : undefined) ?? candidates[0]
        setState(matched ? { status: 'ready', term: matched } : { status: 'missing' })
      } catch (error) {
        if (cancelled) return
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : '读取术语失败',
        })
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [termRef.sourcePath, termRef.term, termRef.type])

  const style: CSSProperties | undefined = anchor
    ? {
        position: 'fixed',
        left: `${Math.max(8, Math.min(anchor.left, window.innerWidth - 276))}px`,
        top: `${
          anchor.bottom + 8 + 292 > window.innerHeight
            ? Math.max(8, anchor.top - 292)
            : anchor.bottom + 8
        }px`,
      }
    : undefined

  return createPortal(
    <div
      className="term-ref-popover term-ref-portal nodrag nowheel"
      style={style}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <header className="term-ref-head">
        <strong>{state.status === 'ready' ? state.term.term : termRef.term}</strong>
        {state.status === 'ready' && state.term.type ? (
          <span className="term-ref-type">{state.term.type}</span>
        ) : null}
      </header>

      {state.status === 'loading' ? (
        <p className="term-ref-muted">正在读取术语…</p>
      ) : null}

      {state.status === 'error' ? (
        <p className="term-ref-muted">读取术语失败：{state.message}</p>
      ) : null}

      {state.status === 'missing' ? (
        <p className="term-ref-muted">
          未在来源文档中找到该术语：{termRef.sourcePath}
        </p>
      ) : null}

      {state.status === 'ready' ? (
        <>
          {state.term.tags.length ? (
            <div className="term-ref-tags">
              {state.term.tags.map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </div>
          ) : null}
          <section className="term-ref-section">
            <h4>说明</h4>
            <p>{state.term.description || '暂无说明'}</p>
          </section>
          {state.term.branches.length ? (
            <section className="term-ref-section">
              <h4>分支说明</h4>
              <ul className="term-ref-branches">
                {state.term.branches.map((branch, index) => {
                  const separator = branch.includes('｜') ? '｜' : branch.includes('|') ? '|' : ''
                  const [first, ...rest] = separator ? branch.split(separator) : [branch]
                  const detail = rest.join(separator).trim()
                  return (
                    <li key={index}>
                      {detail ? (
                        <>
                          <strong>{first.trim()}</strong>
                          <span>{detail}</span>
                        </>
                      ) : (
                        first.trim()
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : null}
          <section className="term-ref-section">
            <h4>示例</h4>
            <p>{state.term.example || '暂无示例'}</p>
          </section>
        </>
      ) : null}
    </div>,
    document.body,
  )
}
