import {voiceRelay} from './scripts/voice-relay.mjs'
import {createInterface} from 'node:readline'
import {homedir} from 'node:os'
import {join} from 'node:path'
const input=createInterface({input:process.stdin})
input.once('line',line=>{
  const key=JSON.parse(line)
  if(typeof key!=='string'||!key)process.exit(78)
  const server=voiceRelay(process.env.CODEX_HOME||join(homedir(),'.codex'),key)
  server.on('error',()=>process.exit(78))
  server.listen(0,'127.0.0.1',()=>console.log(server.address().port))
})
input.once('close',()=>process.exit(0))
