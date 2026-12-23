import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common'
import { existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { dirname } from 'node:path'
import { ctx } from '../context'
import { ApiError } from '../errors'
import {
  createTemplate,
  deleteTemplate,
  getTemplate,
  listTemplates,
  updateTemplate,
} from '../services/flow-templates'
import { dumpFlow, validateFlow } from '../vault/flows'
import {
  atomicWriteText,
  readText,
  sha256Bytes,
} from '../vault/writer'
import { invalidateTreeCache } from '../vault/treeCache'
import {
  bodyRecord,
  errorMessage,
  optionalBody,
  vaultFlowTarget,
} from './helpers'

function flowPayload(
  rel: string,
  target: string,
  flow: Record<string, unknown>,
): Record<string, unknown> {
  const data = Buffer.from(dumpFlow(flow), 'utf8')
  return {
    path: rel,
    flow,
    hash: sha256Bytes(data),
    mtime_ns: Number(statSync(target, { bigint: true }).mtimeNs),
  }
}

@Controller('api')
export class FlowsController {
  // ---- flow files ----------------------------------------------------
  @Get('flows')
  readFlow(@Query('path') rawPath?: string) {
    if (typeof rawPath !== 'string') throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    const { rel, target } = vaultFlowTarget(rawPath)
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `flow not found: ${rel}`)
    if (!statSync(target).isFile()) throw new ApiError(400, 'BAD_REQUEST', `not a file: ${rel}`)
    let text: string
    let raw: Buffer
    try {
      const read = readText(target)
      text = read.text
      raw = read.raw
    } catch {
      throw new ApiError(415, 'UNSUPPORTED_MEDIA', '流程文件不是有效的 UTF-8 文本')
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      throw new ApiError(
        400,
        'FLOW_INVALID',
        `流程文件不是有效的 JSON：${errorMessage(error)}`,
      )
    }
    const flow = validateFlow(parsed)
    return {
      path: rel,
      flow,
      hash: sha256Bytes(raw),
      mtime_ns: Number(statSync(target, { bigint: true }).mtimeNs),
    }
  }

  @Post('flows')
  createFlow(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    if (typeof body.path !== 'string') throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    const { rel, target } = vaultFlowTarget(body.path)
    if (existsSync(target)) throw new ApiError(409, 'CONFLICT', `flow already exists: ${rel}`)
    const flow = validateFlow(body.flow)
    atomicWriteText(target, dumpFlow(flow))
    return flowPayload(rel, target, flow)
  }

  @Put('flows')
  writeFlow(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    if (typeof body.path !== 'string') throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    const { rel, target } = vaultFlowTarget(body.path)
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `flow not found: ${rel}`)
    if (!statSync(target).isFile()) throw new ApiError(400, 'BAD_REQUEST', `not a file: ${rel}`)
    const flow = validateFlow(body.flow)
    if (typeof body.base_hash === 'string' && body.base_hash) {
      let current: string
      try {
        current = sha256Bytes(readText(target).raw)
      } catch (error) {
        throw new ApiError(400, 'BAD_REQUEST', errorMessage(error))
      }
      if (current !== body.base_hash) {
        throw new ApiError(409, 'CONFLICT', 'flow changed on disk since it was opened')
      }
    }
    atomicWriteText(target, dumpFlow(flow))
    return flowPayload(rel, target, flow)
  }

  @Post('flows/rename')
  @HttpCode(200)
  renameFlow(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    const source = vaultFlowTarget(String(body.from ?? ''))
    const target = vaultFlowTarget(String(body.to ?? ''))
    if (!existsSync(source.target) || !statSync(source.target).isFile()) {
      throw new ApiError(404, 'NOT_FOUND', `flow not found: ${source.rel}`)
    }
    if (source.target === target.target) {
      throw new ApiError(400, 'BAD_REQUEST', 'source and target are the same')
    }
    if (existsSync(target.target)) {
      throw new ApiError(409, 'CONFLICT', `target already exists: ${target.rel}`)
    }
    try {
      mkdirSync(dirname(target.target), { recursive: true })
      renameSync(source.target, target.target)
    } catch (error) {
      throw new ApiError(400, 'BAD_REQUEST', errorMessage(error))
    }
    invalidateTreeCache()
    return { from: source.rel, to: target.rel }
  }

  @Delete('flows')
  @HttpCode(204)
  deleteFlow(@Query('path') rawPath?: string) {
    if (typeof rawPath !== 'string' || !rawPath) {
      throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    }
    const { rel, target } = vaultFlowTarget(rawPath)
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `flow not found: ${rel}`)
    if (!statSync(target).isFile()) throw new ApiError(400, 'BAD_REQUEST', `not a file: ${rel}`)
    try {
      unlinkSync(target)
    } catch (error) {
      throw new ApiError(400, 'BAD_REQUEST', errorMessage(error))
    }
    invalidateTreeCache()
  }

  // ---- flow templates ------------------------------------------------
  @Get('flow-templates')
  listTemplates() {
    return listTemplates(ctx().config)
  }

  @Post('flow-templates')
  createTemplate(@Body() rawBody: unknown) {
    return createTemplate(ctx().config, bodyRecord(rawBody))
  }

  @Get('flow-templates/:templateId')
  getTemplate(@Param('templateId') templateId: string) {
    return getTemplate(ctx().config, templateId)
  }

  @Put('flow-templates/:templateId')
  updateTemplate(@Param('templateId') templateId: string, @Body() rawBody: unknown) {
    return updateTemplate(ctx().config, templateId, optionalBody(rawBody))
  }

  @Delete('flow-templates/:templateId')
  @HttpCode(204)
  deleteTemplate(@Param('templateId') templateId: string) {
    deleteTemplate(ctx().config, templateId)
  }
}
