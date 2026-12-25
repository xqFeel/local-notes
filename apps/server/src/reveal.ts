import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { dirname } from 'node:path'
import { getNativeBridge } from './native-bridge'

/** Open a directory or reveal a file in the system file manager. */
export async function revealTarget(target: string): Promise<void> {
  const bridge = getNativeBridge()
  if (bridge?.revealPath) {
    await bridge.revealPath(target)
    return
  }

  const isFile = statSync(target).isFile()
  let command: string
  let args: string[]
  if (process.platform === 'win32') {
    command = 'explorer'
    args = isFile ? ['/select,', target] : [target]
  } else if (process.platform === 'darwin') {
    command = 'open'
    args = isFile ? ['-R', target] : [target]
  } else {
    command = 'xdg-open'
    args = [isFile ? dirname(target) : target]
  }
  const child = spawn(command, args, { detached: true, stdio: 'ignore' })
  child.unref()
}
