import { useState } from 'react'
import clsx from 'clsx'
import { DropdownMenu } from './DropdownMenu'
import { IconButton, Kbd } from '../atoms/controls'
import { KeyboardIcon } from '../atoms/icons'

export interface ShortcutEntry {
  label: string
  keys: string[]
}

export interface ShortcutGroup {
  title: string
  entries: ShortcutEntry[]
}

export interface ShortcutHelpMenuProps {
  groups: ShortcutGroup[]
  label?: string
}

function ShortcutHelpContent({
  groups,
  label,
}: {
  groups: ShortcutGroup[]
  label: string
}) {
  const [activeIndex, setActiveIndex] = useState(0)
  const active = groups[Math.min(activeIndex, Math.max(0, groups.length - 1))]

  return (
    <div className="shortcut-help" role="dialog" aria-label={label}>
      <div className="shortcut-help-title">{label}</div>
      {groups.length > 1 ? (
        <div className="shortcut-help-tabs" role="tablist" aria-label="快捷键分组">
          {groups.map((group, index) => (
            <button
              key={group.title}
              type="button"
              role="tab"
              aria-selected={index === activeIndex}
              className={clsx(
                'shortcut-help-tab',
                index === activeIndex && 'active',
              )}
              onClick={() => setActiveIndex(index)}
            >
              {group.title}
            </button>
          ))}
        </div>
      ) : null}
      {active ? (
        <section
          className="shortcut-help-group"
          role="tabpanel"
          aria-label={active.title}
        >
          <ul>
            {active.entries.map((entry) => (
              <li key={`${entry.label}:${entry.keys.join('+')}`}>
                <span className="shortcut-help-label">{entry.label}</span>
                <span className="shortcut-help-keys">
                  {entry.keys.map((key, index) => (
                    <span key={`${key}:${index}`} className="shortcut-help-key">
                      {index > 0 ? (
                        <span className="shortcut-help-plus" aria-hidden="true">
                          +
                        </span>
                      ) : null}
                      <Kbd>{key}</Kbd>
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

/** Topbar help menu listing the real keyboard shortcuts supported by the current view. */
export function ShortcutHelpMenu({
  groups,
  label = '快捷键与功能',
}: ShortcutHelpMenuProps) {
  return (
    <DropdownMenu
      align="end"
      menuClassName="shortcut-help-menu"
      trigger={({ toggle }) => (
        <IconButton
          label={label}
          onClick={(event) => {
            event.stopPropagation()
            toggle()
          }}
        >
          <KeyboardIcon />
        </IconButton>
      )}
    >
      {() => <ShortcutHelpContent groups={groups} label={label} />}
    </DropdownMenu>
  )
}
