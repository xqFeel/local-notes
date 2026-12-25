import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import type { Response } from 'express'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { ctx } from '../context'
import { ApiError } from '../errors'
import { revealTarget } from '../reveal'
import { bodyRecord, errorMessage, stringParam } from './helpers'

@Controller('api/linked-groups')
export class LinkedGroupsController {
  @Get()
  list() {
    return ctx().linkedGroups.list()
  }

  @Post()
  create(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    return ctx().linkedGroups.create(stringParam(body.path, 'path'), body.permission)
  }

  @Patch(':id')
  updatePermission(@Param('id') id: string, @Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    return ctx().linkedGroups.updatePermission(id, body.permission)
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    ctx().linkedGroups.remove(id)
  }

  @Post(':id/reveal')
  @HttpCode(200)
  async reveal(@Param('id') id: string) {
    const group = ctx().linkedGroups.get(id)
    let isDirectory = false
    try {
      isDirectory = existsSync(group.path) && statSync(group.path).isDirectory()
    } catch {
      isDirectory = false
    }
    if (!isDirectory) {
      throw new ApiError(404, 'GROUP_PATH_MISSING', `引用组路径不存在：${group.path}`)
    }
    try {
      await revealTarget(group.path)
    } catch (error) {
      throw new ApiError(500, 'REVEAL_FAILED', errorMessage(error))
    }
    return { opened: true }
  }

  @Get(':id/tree')
  tree(@Param('id') id: string, @Query('path') path?: string) {
    return ctx().linkedGroups.tree(id, path)
  }

  @Get(':id/file')
  readFile(@Param('id') id: string, @Query('path') path?: string) {
    return ctx().linkedGroups.readFile(id, stringParam(path, 'path'))
  }

  @Put(':id/file/content')
  writeFile(@Param('id') id: string, @Body() rawBody: unknown) {
    return ctx().linkedGroups.writeFileContent(id, bodyRecord(rawBody))
  }

  @Post(':id/files')
  createFile(@Param('id') id: string, @Body() rawBody: unknown) {
    return ctx().linkedGroups.createFile(id, bodyRecord(rawBody))
  }

  @Post(':id/files/rename')
  @HttpCode(200)
  renameFile(@Param('id') id: string, @Body() rawBody: unknown) {
    return ctx().linkedGroups.renameFile(id, bodyRecord(rawBody))
  }

  @Delete(':id/files')
  @HttpCode(204)
  deleteFile(@Param('id') id: string, @Query('path') path?: string) {
    ctx().linkedGroups.deleteFile(id, stringParam(path, 'path'))
  }

  @Post(':id/folders')
  createFolder(@Param('id') id: string, @Body() rawBody: unknown) {
    return ctx().linkedGroups.createFolder(id, bodyRecord(rawBody))
  }

  @Post(':id/folders/rename')
  @HttpCode(200)
  renameFolder(@Param('id') id: string, @Body() rawBody: unknown) {
    return ctx().linkedGroups.renameFolder(id, bodyRecord(rawBody))
  }

  @Delete(':id/folders')
  @HttpCode(204)
  deleteFolder(
    @Param('id') id: string,
    @Query('path') path?: string,
    @Query('recursive') recursive?: string,
  ) {
    ctx().linkedGroups.deleteFolder(
      id,
      stringParam(path, 'path'),
      recursive === '1' || recursive === 'true',
    )
  }

  @Post(':id/assets')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 100 * 1024 * 1024 } }))
  uploadAsset(
    @Param('id') id: string,
    @Body('note_path') notePath?: string,
    @UploadedFile() file?: { originalname: string; mimetype: string; buffer: Buffer },
  ) {
    if (!notePath) throw new ApiError(400, 'BAD_REQUEST', 'note_path is required')
    if (!file) throw new ApiError(400, 'BAD_REQUEST', 'file is required')
    return ctx().linkedGroups.uploadAsset(id, notePath, file, ctx().config.maxAssetMb)
  }

  @Get(':id/asset')
  readAsset(
    @Param('id') id: string,
    @Res() res: Response,
    @Query('path') path?: string,
  ) {
    const { target, contentType } = ctx().linkedGroups.readAsset(id, stringParam(path, 'path'))
    const data = readFileSync(target)
    res.setHeader('Content-Type', contentType)
    res.setHeader('Cache-Control', 'no-cache')
    res.send(data)
  }
}
