import {
  ActivityViewIcon,
  BrandLogo,
  ChevronLeftIcon,
  DocumentViewIcon,
  DropdownMenu,
  FolderIcon,
  FolderOpenIcon,
  ModulesIcon,
  MoreIcon,
  SearchField,
  SettingsIcon,
} from '@local-notes/ui'
import clsx from 'clsx'
import type { ReactNode } from 'react'

export interface SidebarViewProps {
  isSettings: boolean
  isFlowTemplates: boolean
  treeSlot: ReactNode
  paletteSlot: ReactNode
  onGoHome: () => void
  onGoSettings: () => void
  onGoFlowTemplates: () => void
  onOpenFolder: () => void
  onCreateFolder: () => void
  onCreateFlow: () => void
  onCreateDoc: () => void
  onCollapse: () => void
  onOpenPalette: () => void
}

/** Presentational application sidebar shell. */
export function SidebarView({
  isSettings,
  isFlowTemplates,
  treeSlot,
  paletteSlot,
  onGoHome,
  onGoSettings,
  onGoFlowTemplates,
  onOpenFolder,
  onCreateFolder,
  onCreateFlow,
  onCreateDoc,
  onCollapse,
  onOpenPalette,
}: SidebarViewProps) {
  return (
    <aside className="app-sidebar">
      <div className="sidebar-top">
        <div className="brand-row">
          <button className="brand-link" type="button" title="返回工作台" onClick={onGoHome}>
            <span className="brand-mark" aria-hidden="true">
              <BrandLogo size={30} />
            </span>
            <span className="brand-name">知笺</span>
          </button>
          <button
            className="sidebar-collapse"
            type="button"
            aria-label="收起目录"
            title="收起目录"
            onClick={onCollapse}
          >
            <ChevronLeftIcon />
          </button>
        </div>

        <SearchField
          onClick={onOpenPalette}
          actions={
            <>
              <DropdownMenu
                align="end"
                trigger={({ open, toggle }) => (
                  <button
                    className={clsx('quick-action', (open || isFlowTemplates) && 'active')}
                    type="button"
                    aria-label="功能模块"
                    title="功能模块"
                    onClick={toggle}
                  >
                    <ModulesIcon />
                  </button>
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

              <DropdownMenu
                align="end"
                trigger={({ open, toggle }) => (
                  <button
                    className={clsx('quick-action', open && 'active')}
                    type="button"
                    aria-label="新建"
                    title="新建"
                    onClick={toggle}
                  >
                    <MoreIcon />
                  </button>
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
                  </div>
                )}
              </DropdownMenu>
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
