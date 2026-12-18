import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common'
import { ctx } from '../context'
import { bodyRecord, optionalBody, stringParam } from './helpers'

@Controller('api/import')
export class ImportsController {
  @Post('inspect')
  @HttpCode(200)
  inspect(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    return ctx().imports.inspect(stringParam(body.path, 'path'))
  }

  @Post('copy/start')
  @HttpCode(202)
  startCopy(@Body() rawBody: unknown) {
    return ctx().imports.startCopy(bodyRecord(rawBody))
  }

  @Get('copy/status/:taskId')
  status(@Param('taskId') taskId: string) {
    return ctx().imports.status(taskId)
  }

  @Post('copy/:taskId/cancel')
  @HttpCode(200)
  cancel(@Param('taskId') taskId: string, @Body() rawBody: unknown) {
    void optionalBody(rawBody)
    return ctx().imports.cancel(taskId)
  }
}
