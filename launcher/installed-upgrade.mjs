import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {resolve} from 'node:path'

export async function upgrade(){
  const app=resolve(import.meta.dirname,'../../..')
  await promisify(execFile)('/usr/bin/open',[app,'--args','--update',String(process.pid)])
  return '请在 Codex Luma 更新窗口中继续。'
}
