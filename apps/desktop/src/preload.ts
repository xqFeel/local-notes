import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('localNotesDesktop', {
  isDesktop: true,
  platform: process.platform,
})
