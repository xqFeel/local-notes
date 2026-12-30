import { Body, Controller, Delete, Get, HttpCode, Post, Query } from '@nestjs/common'
import { ctx } from '../context'
import { ApiError } from '../errors'
import { bodyRecord, stringParam } from './helpers'

@Controller('api/locks')
export class LocksController {
  @Get()
  list() {
    return ctx().locks.list()
  }

  @Post()
  lock(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    return ctx().locks.lock(stringParam(body.path, 'path'))
  }

  @Delete()
  @HttpCode(204)
  unlock(@Query('path') rawPath?: string) {
    if (typeof rawPath !== 'string' || !rawPath) {
      throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    }
    ctx().locks.unlock(rawPath)
  }
}
