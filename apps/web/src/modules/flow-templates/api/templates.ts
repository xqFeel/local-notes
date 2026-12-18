import { api } from '@custom-notes/shared'
import type { FlowTemplate, FlowTemplateInput, FlowTemplateUpdate } from '../model/types'

export async function listFlowTemplates(): Promise<FlowTemplate[]> {
  const data = await api.get<{ templates: FlowTemplate[] }>('/flow-templates')
  return data.templates ?? []
}

export async function fetchFlowTemplate(id: string): Promise<FlowTemplate> {
  return api.get<FlowTemplate>(`/flow-templates/${encodeURIComponent(id)}`)
}

export async function createFlowTemplate(input: FlowTemplateInput): Promise<FlowTemplate> {
  return api.post<FlowTemplate>('/flow-templates', {
    name: input.name,
    description: input.description ?? '',
    sequence: input.sequence ?? 0,
    frames: input.frames ?? [],
    nodes: input.nodes ?? [],
    edges: input.edges ?? [],
  })
}

export async function updateFlowTemplate(
  id: string,
  update: FlowTemplateUpdate,
): Promise<FlowTemplate> {
  return api.put<FlowTemplate>(`/flow-templates/${encodeURIComponent(id)}`, update)
}

export async function deleteFlowTemplate(id: string): Promise<void> {
  await api.del(`/flow-templates/${encodeURIComponent(id)}`)
}
