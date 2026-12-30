import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {mkdirSync,openSync,closeSync,constants} from 'node:fs'
import {createHash} from 'node:crypto'

const validId=value=>typeof value==='string'&&/^[\w:-]{1,160}$/.test(value)
// A cleared row is a tombstone. Removing it would let an old window recreate version zero.
export function roleMemory(form,home=process.env.CODEX_HOME||join(homedir(),'.codex')){
  let db
  try{
    const {account,thread,operation,revision,role,turnId,clientUserMessageId,scope}=form
    if(!validId(account)||!validId(thread)||!['read','commit','clear'].includes(operation))throw Error()
    const key=createHash('sha256').update(JSON.stringify([account,thread])).digest('hex')
    const dir=join(home,'luma'),file=join(dir,'roles.sqlite')
    mkdirSync(dir,{recursive:true,mode:0o700})
    closeSync(openSync(file,constants.O_CREAT|constants.O_RDWR|(constants.O_NOFOLLOW||0),0o600))
    db=new DatabaseSync(file)
    db.exec(`PRAGMA busy_timeout=750; PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS roles (key TEXT PRIMARY KEY, revision INTEGER NOT NULL, role TEXT NOT NULL, scope INTEGER NOT NULL, turn TEXT, message TEXT);`)
    if(operation==='read')return db.prepare('SELECT revision,role,scope FROM roles WHERE key=?').get(key)??{revision:0,role:'',scope:0}
    const clear=operation==='clear'
    if(!clear&&(!Number.isSafeInteger(revision)||revision<0||!validId(turnId)||!validId(clientUserMessageId)||
      typeof role!=='string'||role.length>240||/[\x00-\x1f\x7f]|sk-|Bearer\s|https?:\/\/|password\s*[:=]|token\s*[:=]/i.test(role)||
      !Number.isInteger(scope)||scope<0||scope>3))throw Error()
    db.exec('BEGIN IMMEDIATE')
    const row=db.prepare('SELECT revision,turn,message FROM roles WHERE key=?').get(key)
    const version=row?.revision??0
    if(!clear&&(version!==revision||row?.turn===turnId||row?.message===clientUserMessageId))return {conflict:true}
    db.prepare('INSERT OR REPLACE INTO roles VALUES (?,?,?,?,?,?)').run(key,version+1,clear?'':role.trim(),clear?0:scope,clear?null:turnId,clear?null:clientUserMessageId)
    db.exec('COMMIT')
    return {revision:version+1}
  }catch{return {unavailable:true}}finally{db?.close()}
}
