import {execFileSync as exec} from 'node:child_process'
export const app='/Applications/ChatGPT.app'
export function clientPid(table,uid=process.getuid()){
  const clients=table.split('\n').map(line=>line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/))
    .filter(row=>row&&Number(row[1])===uid&&row[3]===app+'/Contents/MacOS/ChatGPT')
  if(clients.length>1)throw Error('当前用户有多个客户端进程，停止操作')
  return clients[0]?.[2]
}
export function version(){
  const v=exec('/usr/bin/plutil',['-extract','CFBundleShortVersionString','raw',app+'/Contents/Info.plist'],{encoding:'utf8'}).trim()
  const bundle=exec('/usr/bin/plutil',['-extract','CFBundleIdentifier','raw',app+'/Contents/Info.plist'],{encoding:'utf8'}).trim()
  if(bundle!=='com.openai.codex'||!v)throw Error('无法核对客户端身份')
  return v
}
export function owner(port){
  if(!/^\d{4,5}$/.test(port)||+port<1024||+port>65535) throw Error('无效端口')
  const opts={encoding:'utf8',stdio:['ignore','pipe','ignore']}
  // 按内核监听套接字核验，避免把同一套接字的多个文件描述符计为多个监听。
  const rows=exec('/usr/sbin/netstat',['-anv','-p','tcp'],{...opts,maxBuffer:16*1024*1024})
    .split('\n').map(line=>line.trim().split(/\s+/))
    .filter(r=>r[5]==='LISTEN' && r[3].endsWith('.'+port))
  if(!rows.length){
    // 某些图形化启动环境下 netstat 不返回数据。核对精确监听地址、主进程参数和继承关系。
    let records
    try{records=exec('/usr/sbin/lsof',['-nP','-iTCP:'+port,'-sTCP:LISTEN','-Fpn'],{...opts,timeout:3000}).trim().split('\n')}
    catch{throw Error('未检测到调试监听')}
    const pids=records.filter(x=>/^p\d+$/.test(x)).map(x=>x.slice(1))
    const addresses=records.filter(x=>x.startsWith('n'))
    if(!pids.length||addresses.length<pids.length||addresses.some(x=>x!=='n127.0.0.1:'+port))throw Error('监听地址不匹配')
    const ps=(id,key)=>exec('/bin/ps',['-p',id,'-o',key+'='],opts).trim()
    if(pids.some(id=>ps(id,'uid')!==String(process.getuid())))throw Error('监听进程不属于当前用户')
    const mains=pids.filter(id=>ps(id,'comm')===app+'/Contents/MacOS/ChatGPT')
    if(mains.length!==1)throw Error('未匹配到唯一的 ChatGPT 主进程')
    const main=mains[0],args=ps(main,'args').split(/\s+/)
    if(!args.includes('--remote-debugging-port='+port)||!args.includes('--remote-debugging-address=127.0.0.1')||
       pids.some(id=>id!==main&&ps(id,'ppid')!==main))throw Error('调试进程归属异常')
    return main
  }
  const ids=new Set(rows.map(r=>r.slice(10).join(' ').match(/:(\d+)\s/)?.[1]))
  if(rows.some(r=>r[3]!=='127.0.0.1.'+port)||ids.size!==1||ids.has(undefined))
    throw Error('监听地址或进程异常，监听数 '+rows.length+'，进程数 '+ids.size)
  const [pid]=ids
  if(clientPid(exec('/bin/ps',['-p',pid,'-o','uid=,pid=,comm='],opts))!==pid) throw Error('端口不属于当前用户的 ChatGPT，拒绝连接')
  return pid
}
export function identity(pid){
  if(!/^[1-9]\d*$/.test(String(pid)))return ''
  try{
    const row=exec('/bin/ps',['-p',String(pid),'-o','uid=,lstart=,comm='],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
    const match=row.match(/^(\d+)\s+(.+)$/)
    return match&&Number(match[1])===process.getuid()?match[2]:''
  }catch{return ''}
}
