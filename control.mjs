import {state} from './paths.mjs'
import {join} from 'node:path'
import {removeVisual} from './theme/bridge.mjs'
import {readFileSync} from 'node:fs'
import {owner,version} from './runtime.mjs'
import {connect} from './connection.mjs'
const [action,explicit]=process.argv.slice(2)
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8').trim()
async function run(){
  if(!['check','on','off','verify'].includes(action)) throw Error('未知操作')
  if(action!=='off') version()
  let port=explicit
  if(!port)try{port=readFileSync(join(state,'.port'),'utf8').trim()}catch{throw Error('请先运行「启动增强」')}
  const session=await connect(port,owner(port))
  try{
    if(action==='off')await session.evaluate(removeVisual)
    const reader=read('reader.js')
    const script=action==='verify'?'('+read('verify.js')+')('+reader+')':reader+'('+JSON.stringify(action)+')'
    return await session.evaluate(script)
  }finally{session.close()}
}
try{console.log(await run())}catch(e){console.error(e.message==='fetch failed'?'无法连接本机调试端口。':e.message);process.exitCode=1}
