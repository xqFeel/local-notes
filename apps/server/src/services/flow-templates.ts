import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { AppConfig } from '../config'
import { ApiError } from '../errors'
import { atomicWriteText } from '../vault/writer'

export const TEMPLATE_SUFFIX = '.flow-template.json'
export const TEMPLATE_KIND = 'local-notes.flow-template'
export const TEMPLATE_SCHEMA_VERSION = 1
const LEGACY_TEMPLATE_KIND = ['custom', 'notes'].join('-') + '.flow-template'
const TEMPLATE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

function now(): string {
  return new Date().toISOString()
}

function templatesDir(config: AppConfig): string {
  return join(config.vault, '.notes', 'flow-templates')
}

function dumpTemplate(template: Record<string, unknown>): string {
  return JSON.stringify(template, null, 2) + '\n'
}

function templateFile(config: AppConfig, id: string): string {
  return join(templatesDir(config), `${id}${TEMPLATE_SUFFIX}`)
}

function validateId(id: string): string {
  if (!TEMPLATE_ID_RE.test(id)) throw new ApiError(400, 'INVALID_ID', 'invalid template id')
  return id
}

function commonFlowTemplate(): Record<string, unknown> {
  return {
    kind: TEMPLATE_KIND,
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    id: 'common-flow',
    name: '公共流程',
    description: '页面进入、用户操作、请求结果、结果处理四个通用阶段',
    updatedAt: now(),
    sequence: 0,
    frames: [
      {
        id: 'frame-entry',
        title: '页面进入',
        description: '公共流程 + 预留补充区域：路由进入、登录态、权限、重定向',
        x: 0,
        y: 0,
        width: 520,
        height: 340,
      },
      {
        id: 'frame-interaction',
        title: '用户操作',
        description: '公共流程 + 预留补充区域：输入、点击、校验、提交、loading',
        x: 0,
        y: 380,
        width: 520,
        height: 320,
      },
      {
        id: 'frame-result',
        title: '请求结果',
        description: '公共流程 + 预留补充区域：成功、业务错误、网络错误、重试',
        x: 0,
        y: 740,
        width: 520,
        height: 360,
      },
      {
        id: 'frame-handle',
        title: '结果处理',
        description: '公共流程 + 预留补充区域：更新状态、反馈、会话、跳转',
        x: 0,
        y: 1140,
        width: 520,
        height: 260,
      },
    ],
    nodes: [
      { id: 'common-start', kind: 'ui', label: '页面进入', x: 30, y: 70, parentId: 'frame-entry' },
      { id: 'common-access', kind: 'decision', label: '访问条件 / 登录态通过?', x: 50, y: 150, parentId: 'frame-entry' },
      { id: 'common-redirect', kind: 'action', label: '拦截 / 重定向', x: 280, y: 150, parentId: 'frame-entry' },
      { id: 'common-render', kind: 'ui', label: '渲染页面', x: 30, y: 240, parentId: 'frame-entry' },
      { id: 'common-interaction', kind: 'action', label: '用户操作 / 交互', x: 30, y: 70, parentId: 'frame-interaction' },
      { id: 'common-loading', kind: 'action', label: 'loading', x: 30, y: 170, parentId: 'frame-interaction' },
      { id: 'common-result', kind: 'decision', label: '请求结果', x: 50, y: 70, parentId: 'frame-result' },
      { id: 'common-business', kind: 'action', label: '业务错误 / 提示 / 重试', x: 280, y: 70, parentId: 'frame-result' },
      { id: 'common-network', kind: 'action', label: '网络错误 / 超时 / 降级', x: 280, y: 180, parentId: 'frame-result' },
      { id: 'common-handle', kind: 'result', label: '结果处理 / 状态更新 / 反馈 / 跳转', x: 30, y: 90, parentId: 'frame-handle' },
    ],
    edges: [
      { id: 'common-e1', source: 'common-start', target: 'common-access', type: 'flow' },
      { id: 'common-e2', source: 'common-access', target: 'common-render', type: 'yes', label: 'Yes', sourceHandle: 'yes' },
      { id: 'common-e3', source: 'common-access', target: 'common-redirect', type: 'no', label: 'No', sourceHandle: 'no' },
      { id: 'common-e4', source: 'common-render', target: 'common-interaction', type: 'flow' },
      { id: 'common-e5', source: 'common-interaction', target: 'common-loading', type: 'flow' },
      { id: 'common-e6', source: 'common-loading', target: 'common-result', type: 'flow' },
      { id: 'common-e7', source: 'common-result', target: 'common-handle', type: 'yes', label: '成功', sourceHandle: 'yes' },
      { id: 'common-e8', source: 'common-result', target: 'common-business', type: 'no', label: '业务错误', sourceHandle: 'no' },
      { id: 'common-e9', source: 'common-result', target: 'common-network', type: 'error', label: '网络错误', sourceHandle: 'no' },
      { id: 'common-e10', source: 'common-business', target: 'common-interaction', type: 'error', label: '重试' },
      { id: 'common-e11', source: 'common-network', target: 'common-loading', type: 'error', label: '重试 / 降级' },
    ],
  }
}

export function ensureSeeded(config: AppConfig): void {
  const root = templatesDir(config)
  const marker = join(root, '.initialized')
  if (existsSync(marker)) return
  mkdirSync(root, { recursive: true })
  const seedPath = join(root, `common-flow${TEMPLATE_SUFFIX}`)
  if (!existsSync(seedPath)) {
    atomicWriteText(seedPath, dumpTemplate(commonFlowTemplate()))
  }
  try {
    atomicWriteText(marker, now() + '\n')
  } catch {
    // Marker failure only repeats the idempotent seed next time.
  }
}

function readTemplate(path: string): Record<string, unknown> {
  let data: unknown
  try {
    data = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    throw new ApiError(400, 'TEMPLATE_INVALID', `invalid template file: ${path.split(/[\\/]/).pop()}`)
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError(400, 'TEMPLATE_INVALID', `invalid template file: ${path.split(/[\\/]/).pop()}`)
  }
  const record = data as Record<string, unknown>
  if (typeof record.id !== 'string' || !TEMPLATE_ID_RE.test(record.id)) {
    throw new ApiError(400, 'TEMPLATE_INVALID', `invalid template id in ${path.split(/[\\/]/).pop()}`)
  }
  for (const key of ['frames', 'nodes', 'edges']) {
    if (!Array.isArray(record[key])) {
      throw new ApiError(400, 'TEMPLATE_INVALID', `template.${key} must be a list`)
    }
  }
  if (record.kind === LEGACY_TEMPLATE_KIND) record.kind = TEMPLATE_KIND
  return record
}

function findTemplate(config: AppConfig, templateId: string): string {
  ensureSeeded(config)
  const path = templateFile(config, validateId(templateId))
  if (!existsSync(path)) {
    throw new ApiError(404, 'NOT_FOUND', `template not found: ${templateId}`)
  }
  return path
}

function validateName(name: string): string {
  const value = name.trim()
  if (!value) throw new ApiError(400, 'BAD_REQUEST', '模板名称不能为空')
  if (value.length > 120) throw new ApiError(400, 'BAD_REQUEST', '模板名称不能超过 120 个字符')
  return value
}

function validateSequence(value: unknown): number {
  const numeric = typeof value === 'number' ? value : 0
  return Math.max(0, Number.isFinite(numeric) ? numeric : 0)
}

export function listTemplates(config: AppConfig): { templates: Array<Record<string, unknown>> } {
  ensureSeeded(config)
  const root = templatesDir(config)
  const templates: Array<Record<string, unknown>> = []
  if (existsSync(root)) {
    for (const name of readdirSync(root)) {
      if (!name.endsWith(TEMPLATE_SUFFIX)) continue
      try {
        templates.push(readTemplate(join(root, name)))
      } catch {
        // Skip invalid template files.
      }
    }
  }
  templates.sort((a, b) => {
    const updatedCompare = String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))
    if (updatedCompare !== 0) return updatedCompare
    return String(b.name ?? '').localeCompare(String(a.name ?? ''))
  })
  return { templates }
}

export function getTemplate(config: AppConfig, templateId: string): Record<string, unknown> {
  return readTemplate(findTemplate(config, templateId))
}

export function createTemplate(
  config: AppConfig,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  ensureSeeded(config)
  const id = `tpl-${randomUUID().replace(/-/g, '').slice(0, 12)}`
  const template: Record<string, unknown> = {
    kind: TEMPLATE_KIND,
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    id,
    name: validateName(String(payload.name ?? '')),
    description: String(payload.description ?? '').trim(),
    updatedAt: now(),
    sequence: validateSequence(payload.sequence),
    frames: Array.isArray(payload.frames) ? payload.frames : [],
    nodes: Array.isArray(payload.nodes) ? payload.nodes : [],
    edges: Array.isArray(payload.edges) ? payload.edges : [],
  }
  atomicWriteText(templateFile(config, id), dumpTemplate(template))
  return template
}

export function updateTemplate(
  config: AppConfig,
  templateId: string,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const path = findTemplate(config, templateId)
  const template = readTemplate(path)
  if (payload.name !== undefined && payload.name !== null) {
    template.name = validateName(String(payload.name))
  }
  if (payload.description !== undefined && payload.description !== null) {
    template.description = String(payload.description).trim()
  }
  if (payload.sequence !== undefined && payload.sequence !== null) {
    template.sequence = validateSequence(payload.sequence)
  }
  for (const key of ['frames', 'nodes', 'edges']) {
    if (Array.isArray(payload[key])) template[key] = payload[key]
  }
  template.updatedAt = now()
  atomicWriteText(path, dumpTemplate(template))
  return template
}

export function deleteTemplate(config: AppConfig, templateId: string): void {
  const path = findTemplate(config, templateId)
  try {
    unlinkSync(path)
  } catch (error) {
    throw new ApiError(400, 'BAD_REQUEST', error instanceof Error ? error.message : String(error))
  }
}
