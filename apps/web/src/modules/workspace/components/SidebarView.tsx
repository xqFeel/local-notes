import {
  ActivityViewIcon,
  BrandLogo,
  DocumentViewIcon,
  DropdownMenu,
  FolderIcon,
  FolderOpenIcon,
  GraphViewIcon,
  ModulesIcon,
  MoreIcon,
  SearchField,
  SettingsIcon,
  SidebarToggleButton,
  Tooltip,
  TrashIcon,
} from '@local-notes/ui'
import clsx from 'clsx'
import type { ReactNode } from 'react'

export interface SidebarViewProps {
  isSettings: boolean
  isFlowTemplates: boolean
  treeSlot: ReactNode
  paletteSlot: ReactNode
  batchActionSlot?: ReactNode
  batchMode: boolean
  initialState: boolean
  onGoHome: () => void
  onGoSettings: () => void
  onGoFlowTemplates: () => void
  onOpenFolder: () => void
  onRevealWorkspace: () => void
  onCreateFolder: () => void
  onCreateFlow: () => void
  onCreateDoc: () => void
  onToggleBatchDelete: () => void
  onOpenGraph: () => void
  onCollapse: () => void
  onOpenPalette: () => void
}

/** Presentational application sidebar shell. */
export function SidebarView({
  isSettings,
  isFlowTemplates,
  treeSlot,
  paletteSlot,
  batchActionSlot,
  batchMode,
  initialState,
  onGoHome,
  onGoSettings,
  onGoFlowTemplates,
  onOpenFolder,
  onRevealWorkspace,
  onCreateFolder,
  onCreateFlow,
  onCreateDoc,
  onToggleBatchDelete,
  onOpenGraph,
  onCollapse,
  onOpenPalette,
}: SidebarViewProps) {
  return (
    <aside className="app-sidebar">
      <div className="sidebar-top">
        <div className="brand-row">
          <div className="brand-link">
            <Tooltip content="返回工作台">
              <span
                className="brand-logo"
                role="button"
                tabIndex={0}
                aria-label="返回工作台"
                onClick={onGoHome}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onGoHome()
                  }
                }}
              >
                <span className="brand-mark" aria-hidden="true">
                  <BrandLogo size={30} />
                </span>
              </span>
            </Tooltip>
            <span className="brand-name">知笺</span>
          </div>
          <SidebarToggleButton collapsed={false} onClick={onCollapse} />
        </div>

        <SearchField
          onClick={onOpenPalette}
          disabled={initialState}
          label={initialState ? '添加目录或文档后可搜索' : '快速搜索'}
          actions={
            <>
              <DropdownMenu
                align="end"
                trigger={({ open, toggle }) => (
                  <Tooltip content="功能模块">
                    <button
                      className={clsx('quick-action', (open || isFlowTemplates) && 'active')}
                      type="button"
                      aria-label="功能模块"
                      onClick={toggle}
                    >
                      <ModulesIcon />
                    </button>
                  </Tooltip>
                )}
              >
                {(close) => (
                  <div className="quick-menu">
                    <button
                      type="button"
                      onClick={() => {
                        close()
                        onGoFlowTemplates()
                      }}
                    >
                      <ActivityViewIcon />
                      流程模板管理
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        close()
                        onOpenFolder()
                      }}
                    >
                      <FolderOpenIcon />
                      打开文件夹…
                    </button>
                  </div>
                )}
              </DropdownMenu>

              {initialState ? null : (
                <>
                  <DropdownMenu
                  align="end"
                  trigger={({ open, toggle }) => (
                    <Tooltip content="更多">
                      <button
                        className={clsx('quick-action', open && 'active')}
                        type="button"
                        aria-label="更多"
                        onClick={toggle}
                      >
                        <MoreIcon />
                      </button>
                    </Tooltip>
                  )}
                >
                  {(close) => (
                    <div className="quick-menu">
                      <button
                        type="button"
                        onClick={() => {
                          close()
                          onCreateFolder()
                        }}
                      >
                        <FolderIcon />
                        新建目录
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          close()
                          onCreateFlow()
                        }}
                      >
                        <ActivityViewIcon />
                        新建流程
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          close()
                          onCreateDoc()
                        }}
                      >
                        <DocumentViewIcon />
                        新建文档
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          close()
                          onRevealWorkspace()
                        }}
                      >
                        <FolderOpenIcon />
                        打开所在目录
                      </button>
                      <div className="quick-menu-divider" />
                      <button
                        type="button"
                        onClick={() => {
                          close()
                          onToggleBatchDelete()
                        }}
                      >
                        <TrashIcon />
                        {batchMode ? '退出批量删除' : '批量删除'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          close()
                          onOpenGraph()
                        }}
                      >
                        <GraphViewIcon />
                        全部图谱
                      </button>
                    </div>
                  )}
                  </DropdownMenu>
                  {batchActionSlot}
                </>
              )}
            </>
          }
        />
      </div>

      <div className="sidebar-tree">{treeSlot}</div>

      <div className="sidebar-bottom">
        <button
          className={clsx('settings-button', isSettings && 'active')}
          type="button"
          onClick={onGoSettings}
        >
          <span className="settings-icon" aria-hidden="true">
            <SettingsIcon />
          </span>
          设置
        </button>
      </div>

      {paletteSlot}
    </aside>
  )
}
