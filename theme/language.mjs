import {homedir} from 'node:os'
import {join,dirname} from 'node:path'
import {mkdirSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {randomUUID} from 'node:crypto'

const windows=process.platform==='win32'
const file=join(windows?join(process.env.LOCALAPPDATA,'Codex Luma Preview07'):join(homedir(),'Library/Application Support/Codex Luma'),'language')
export const languages=['system','zh-CN','en']
export function preference(path=file){
  try{const value=readFileSync(path,'utf8').trim();if(languages.includes(value))return value}catch{}
  return 'system'
}
export function saveLanguage(value,path=file){
  if(!languages.includes(value))return false
  const temp=path+'.'+randomUUID()
  try{
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(temp,value,{flag:'wx',mode:0o600})
    renameSync(temp,path)
    return true
  }catch{try{rmSync(temp,{force:true})}catch{}return false}
}
export const supportedLanguage=locale=>/^zh(?:[-_]|$)/i.test(locale)?'zh-CN':'en'
export async function systemLanguage(){
  try{
    if(windows)return supportedLanguage(process.env.LUMA_UI_LANGUAGE||Intl.DateTimeFormat().resolvedOptions().locale)
    const {stdout}=await promisify(execFile)('/usr/bin/defaults',['read','-g','AppleLanguages'],{timeout:3000})
    const locale=stdout.match(/[a-zA-Z]+[-_a-zA-Z0-9]*/)?.[0]
    if(locale)return supportedLanguage(locale)
  }catch{}
  return supportedLanguage(Intl.DateTimeFormat().resolvedOptions().locale)
}
export async function languageRequest(c,value){
  if(value!=='refresh'&&!languages.includes(value))return
  const binding=c.onBinding,seq=c.languageSequence=(c.languageSequence||0)+1
  const ok=value==='refresh'||saveLanguage(value)
  const mode=preference(),system=await systemLanguage()
  if(c.closed||binding!==c.onBinding||seq!==c.languageSequence)return
  await c.evaluate(`(()=>{document.getElementById('cp-dock')?.applyLanguage?.(${JSON.stringify({mode,system,ok})});return 'ok'})()`).catch(()=>{})
}
