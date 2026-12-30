import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common'
import type { Response } from 'express'

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const STATUS_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA',
  423: 'LOCKED',
  422: 'UNPROCESSABLE_ENTITY',
  500: 'INTERNAL_ERROR',
  501: 'NOT_IMPLEMENTED',
}

export function errorBody(code: string, message: string) {
  return { error: { code, message } }
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>()
    if (response.headersSent) return

    if (exception instanceof ApiError) {
      response.status(exception.status).json(errorBody(exception.code, exception.message))
      return
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus()
      const payload = exception.getResponse()
      let code = STATUS_CODES[status] ?? 'HTTP_ERROR'
      let message = exception.message
      if (payload && typeof payload === 'object') {
        const record = payload as Record<string, unknown>
        if (typeof record.code === 'string') code = record.code
        if (typeof record.message === 'string') message = record.message
        else if (Array.isArray(record.message)) message = record.message.join(', ')
      } else if (typeof payload === 'string') {
        message = payload
      }
      response.status(status).json(errorBody(code, message))
      return
    }

    const maybeMulter = exception as { code?: string; message?: string }
    if (maybeMulter?.code === 'LIMIT_FILE_SIZE') {
      response
        .status(413)
        .json(errorBody('PAYLOAD_TOO_LARGE', maybeMulter.message || 'asset too large'))
      return
    }

    console.error('[server] unhandled error:', exception)
    const message =
      exception instanceof Error ? exception.message : 'internal server error'
    response
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json(errorBody('INTERNAL_ERROR', message))
  }
}
