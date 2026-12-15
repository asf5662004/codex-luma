import {readFileSync} from 'node:fs'
import {verify,createPublicKey} from 'node:crypto'
import assert from 'node:assert/strict'

const [folder,version,publicKey]=process.argv.slice(2)
const name='Codex-Luma-'+version+'.zip'
const xml=readFileSync(folder+'/appcast.xml','utf8')
const data=readFileSync(folder+'/'+name)
const signature=Buffer.from(xml.match(/sparkle:edSignature="([^"]+)"/)[1],'base64')
const key=createPublicKey({format:'der',type:'spki',key:Buffer.concat([
  Buffer.from('302a300506032b6570032100','hex'),Buffer.from(publicKey,'base64')
])})
assert(xml.includes('<sparkle:version>'+version+'</sparkle:version>'))
assert(xml.includes('url="https://github.com/asf5662004/codex-luma/releases/download/v'+version+'/'+name+'"'))
assert(xml.includes('length="'+data.length+'"'))
assert(verify(null,data,key,signature),'invalid Sparkle signature')
data[0]^=1
assert(!verify(null,data,key,signature),'tampered package accepted')
console.log('Sparkle update verified, modified archive rejected')
