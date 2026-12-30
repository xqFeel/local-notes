import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Put,
  Query,
} from '@nestjs/common'
import { existsSync, statSync, unlinkSync } from 'node:fs'
import { ctx } from '../context'
import { ApiError } from '../errors'
import { dumpFlow, validateFlow } from '../vault/flows'
import { moveErrorMessage, movePath } from '../vault/fsMove'
import {
  atomicWriteText,
  readText,
  sha256Bytes,
} from '../vault/writer'
import { invalidateTreeCache } from '../vault/treeCache'
import {
  bodyRecord,
  errorMessage,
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
    ctx().locks.assertWritable(rel, '创建')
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
    ctx().locks.assertWritable(rel, '修改')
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
  async renameFlow(@Body() rawBody: unknown) {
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
    ctx().locks.assertWritable(source.rel, '移动')
    ctx().locks.assertWritable(target.rel, '移动')
    try {
      await movePath(source.target, target.target)
    } catch (error) {
      throw new ApiError(400, 'BAD_REQUEST', moveErrorMessage(error))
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
    ctx().locks.assertWritable(rel, '删除')
    try {
      unlinkSync(target)
    } catch (error) {
      throw new ApiError(400, 'BAD_REQUEST', errorMessage(error))
    }
    invalidateTreeCache()
  }
}
