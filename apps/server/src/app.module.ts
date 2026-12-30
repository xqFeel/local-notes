import { Module } from '@nestjs/common'
import { FlowsController } from './api/flows.controller'
import { ImportsController } from './api/imports.controller'
import { IndexDocsController } from './api/index-docs.controller'
import { LinkedGroupsController } from './api/linked-groups.controller'
import { LocksController } from './api/locks.controller'
import { SystemController } from './api/system.controller'
import { VaultFilesController } from './api/vault-files.controller'

@Module({
  controllers: [
    SystemController,
    VaultFilesController,
    FlowsController,
    IndexDocsController,
    LinkedGroupsController,
    LocksController,
    ImportsController,
  ],
})
export class AppModule {}
