// Keep desktop policy probes separate from a long-running app-server.
export function splitStartup(args){
  const index=args.findIndex(a=>a==='--print-startup-config'||a==='--startup-oauth')
  if(index<0)return {normal:args,startup:false}
  if(!args.slice(0,index).includes('app-server')||args[index+1]!=='--startup-client-info')throw Error('启动检查参数不完整')
  const client=JSON.parse(args[index+2])
  if(client.name!=='codex_desktop'||client.title!=='Codex Desktop'||typeof client.version!=='string'||
    !/^[\w.+-]{1,80}$/.test(client.version)||Object.keys(client).length!==3)throw Error('未知启动检查客户端')
  return {normal:[...args.slice(0,index),...args.slice(index+3)],startup:true}
}
