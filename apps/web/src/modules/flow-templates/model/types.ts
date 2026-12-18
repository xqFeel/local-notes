import type { ActivityEdge, ActivityFrame, ActivityNode } from '@/modules/activity'

export interface FlowTemplate {
  kind: string
  schemaVersion: number
  id: string
  name: string
  description: string
  updatedAt: string
  sequence: number
  frames: ActivityFrame[]
  nodes: ActivityNode[]
  edges: ActivityEdge[]
}

export interface FlowTemplateInput {
  name: string
  description?: string
  sequence?: number
  frames?: ActivityFrame[]
  nodes?: ActivityNode[]
  edges?: ActivityEdge[]
}

export type FlowTemplateUpdate = Partial<FlowTemplateInput>

export const EMPTY_TEMPLATE_ID = '__empty__'
