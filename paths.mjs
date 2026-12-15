import {homedir} from 'node:os'
import {join} from 'node:path'
import {mkdirSync} from 'node:fs'

export const engine=import.meta.dirname
export const installed=engine.endsWith('.app/Contents/Resources/engine')
function directory(folder){
  const path=join(homedir(),'Library',folder,'Codex Luma')
  mkdirSync(path,{recursive:true,mode:0o700})
  return path
}
export const state=installed?directory('Application Support'):engine
export const logFile=installed?join(directory('Logs'),'session.log'):join(engine,'实机验证.txt')
export const resource=name=>join(engine,name)
