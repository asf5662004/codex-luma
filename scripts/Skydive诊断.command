#!/bin/zsh -f
# 只读诊断。唯一的文件输出是当前用户可读的脱敏报告。
umask 077
unset NODE_OPTIONS NODE_PATH NODE_COMPILE_CACHE NODE_EXTRA_CA_CERTS NODE_USE_ENV_PROXY
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
cd / || exit 1
nodebin=/Applications/ChatGPT.app/Contents/Resources/node
if [[ ! -x "$nodebin" ]]; then
  print '未找到 /Applications/ChatGPT.app 自带的 Node.js，请确认已安装 Codex 客户端。'
  exit 1
fi
print '正在核对本机版本、现有登录状态与最近 15 分钟的日志，约需 5～15 秒…'
"$nodebin" --disable-warning=ExperimentalWarning --input-type=module - 2>/dev/null <<'JS'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {homedir} from 'node:os'
import path from 'node:path'
const home=homedir(), standard=home+'/.codex', app='/Applications/ChatGPT.app'
const support=home+'/Library/Application Support/Codex Luma'
const unknown='未确认', lines=[]
const add=(label,value)=>lines.push(value===undefined?'\n'+label:label+'  '+value)
function run(file,args,timeout=4000){
  try{return execFileSync(file,args,{encoding:'utf8',timeout,maxBuffer:12*1024*1024,stdio:['ignore','pipe','ignore']}).trim()}catch{return null}
}
function read(file,tail=false){
  let fd
  try{
    fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK)
    const st=fs.fstatSync(fd)
    if(!st.isFile()||(!tail&&st.size>2097152))return null
    const len=Math.min(st.size,2097152),buf=Buffer.alloc(len)
    return buf.toString('utf8',0,fs.readSync(fd,buf,0,len,st.size-len))
  }catch{return null}finally{if(fd!==undefined)fs.closeSync(fd)}
}
function json(s){try{return JSON.parse(s)}catch{return null}}
function version(bundle,key='CFBundleShortVersionString'){
  const s=run('/usr/bin/plutil',['-extract',key,'raw',bundle+'/Contents/Info.plist'])
  return /^\d{1,10}(\.\d{1,10}){0,4}$/.test(s)?s:unknown
}
function stamp(ms){return Number.isFinite(ms)&&ms>0&&ms<8640000000000000?new Date(ms).toISOString().slice(0,19).replace('T',' ')+' UTC':unknown}
const yes=b=>b?'是':'否'
function authType(raw){
  if(raw===null)return '不存在、链接或不可读'
  const a=json(raw)
  if(!a||typeof a!=='object')return '格式异常'
  if(a.auth_mode==='chatgpt')return a.tokens?.access_token?'ChatGPT，含访问凭据（未验证有效性）':'ChatGPT，缺少访问凭据'
  if(a.auth_mode==='apikey'||a.OPENAI_API_KEY)return 'API Key'
  if(a.tokens?.access_token)return '含访问凭据，登录类型待确认'
  return unknown
}
function eventKind(s){
  if(/account\/login\/completed/i.test(s)&&/success["']?\s*[:=]\s*false/i.test(s))return '登录完成通知报告失败'
  if(/token exchange succeeded/i.test(s))return '令牌交换成功'
  if(/token exchange.*(?:error|fail|denied)|(?:failed|error).*exchang/i.test(s))return '令牌交换失败'
  if(/using an api key/i.test(s))return '识别为 API Key'
  if(/timed out|timeout/i.test(s))return '超时'
  if(/address already in use|EADDRINUSE/i.test(s))return '监听地址被占用'
  if(/permission denied|access denied/i.test(s))return '权限被拒绝'
  if(/\b401\b|unauthorized/i.test(s))return '未授权 401'
  if(/\b403\b|forbidden/i.test(s))return '禁止访问 403'
  if(/error|fail|reject|could not|invalid/i.test(s))return '错误或拒绝'
  if(/account\/login\/completed/i.test(s))return '出现登录完成事件（结果待确认）'
  if(/account\/login\/start/i.test(s))return '请求浏览器登录'
  if(/starting device code login flow/i.test(s))return '开始设备码登录'
  if(/token exchange/i.test(s))return '令牌交换请求'
  if(/auth\/callback/i.test(s))return '出现回调相关记录'
  return null
}
const now=Date.now(),cutoff=now-900000
function summarize(raw,system=false){
  if(raw===null)return '日志不可用或读取超时'
  const events=[]
  for(const line of raw.split('\n')){
    const entry=system?json(line):null
    const t=Date.parse(system?entry?.timestamp:line.match(/\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)/)?.[0])
    if(!(t>=cutoff&&t<=Date.now()+1000))continue
    const msg=system?entry?.eventMessage:line
    if(typeof msg!=='string')continue
    const kind=eventKind(msg)
    const origin=system?(entry?.processImagePath?.endsWith('/Skydive')?'Skydive · ':entry?.processImagePath?.endsWith('/SkydiveHelper')?'SkydiveHelper · ':entry?.processImagePath?.endsWith('/codex')?'Codex · ':'系统 · '):''
    if(kind)events.push(stamp(t)+'  '+origin+kind)
  }
  return events.length?'\n  '+events.slice(-10).join('\n  '):'未见可分类事件（不能据此判断登录结果）'
}
const table=run('/bin/ps',['-axww','-o','uid=,pid=,ppid=,comm='])
const procs=(table||'').split('\n').map(s=>s.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/)).filter(m=>m&&+m[1]===process.getuid()).map(([,uid,id,parent,exe])=>({id,parent,exe}))
const args=p=>p?run('/bin/ps',['-ww','-p',p.id,'-o','args='])||'':''
const clients=procs.filter(p=>p.exe===app+'/Contents/MacOS/ChatGPT')
const client=clients.length===1?clients[0]:null
const sky=procs.filter(p=>p.exe.endsWith('/Skydive.app/Contents/MacOS/Skydive'))
const descendants=new Set(client?[client.id]:[])
for(let n=-1;n!==descendants.size;){
  n=descendants.size
  for(const p of procs)if(descendants.has(p.parent))descendants.add(p.id)
}
const servers=procs.filter(p=>descendants.has(p.id)&&p.exe.endsWith('/CodexCLI.app/Contents/MacOS/codex')).map(args).filter(s=>/\sapp-server(\s|$)/.test(s))
const roots=[...new Set(servers.map(s=>s.match(/model_catalog_json="(\/[^"]+)\/luma-routes\/[a-f0-9-]+\/model-catalog\.json"/)?.[1]).filter(Boolean))]
const launch=roots.length===1?roots[0]:null
const shell=process.env.CODEX_HOME||standard
const root=launch||(path.isAbsolute(shell)?shell:standard)
const state=json(read(support+'/.watch'))
const worker=procs.find(p=>p.id===String(state?.pid))
const monitored=!!client&&state?.appPid===client.id&&args(worker).includes('.app/Contents/Resources/engine/session.mjs watch ')
function consensus(re){
  const values=servers.map(s=>s.match(re)?.[1])
  return !values.length||values.some(x=>!x)?unknown:new Set(values).size===1?values[0]:'多个进程不一致'
}
async function panel(){
  const port=String(state?.port)
  if(!monitored||!/^\d{4,5}$/.test(port)||+port<1024||+port>65535)return
  const cmd=args(client).split(/\s+/)
  if(!cmd.includes('--remote-debugging-port='+port)||!cmd.includes('--remote-debugging-address=127.0.0.1'))return
  const rows=run('/usr/sbin/lsof',['-nP','-iTCP:'+port,'-sTCP:LISTEN','-Fpn'])?.split('\n')||[]
  if(!rows.includes('p'+client.id)||!rows.includes('n127.0.0.1:'+port))return
  if(rows.some(r=>r.startsWith('n')&&r!=='n127.0.0.1:'+port||r.startsWith('p')&&!procs.some(p=>p.id===r.slice(1)&&(p.id===client.id||p.parent===client.id))))return
  const host='127.0.0.1:'+port
  const response=await fetch('http://'+host+'/json/list',{redirect:'error',signal:AbortSignal.timeout(2200)})
  const pages=(await response.json()).filter(p=>p.type==='page'&&/^app:\/\/-\/index\.html(\?restoreLastRoute=1)?$/.test(p.url))
  if(pages.length!==1||!/^[-a-zA-Z0-9_]+$/.test(pages[0].id))return
  const url='ws://'+host+'/devtools/page/'+pages[0].id
  if(pages[0].webSocketDebuggerUrl!==url)return
  return new Promise(resolve=>{
    const ws=new WebSocket(url)
    const finish=v=>{clearTimeout(timer);resolve(v);ws.close()}
    const timer=setTimeout(()=>finish(),2500)
    ws.onerror=()=>finish()
    ws.onopen=()=>ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{
      expression:"['#dev-account','#dev-gate'].map(q=>document.getElementById('cp-dock')?.shadowRoot?.querySelector(q)?.textContent)",
      returnByValue:true,silent:true}}))
    ws.onmessage=e=>{const m=json(e.data);if(m?.id===1)finish(m.result?.result?.value)}
  })
}
add('Skydive 只读诊断 v1',stamp(now))
add('1  版本与运行状态')
const os=run('/usr/bin/sw_vers',['-productVersion'])
add('macOS',/^\d+(\.\d+){1,2}$/.test(os)?os:unknown)
add('Codex',version(app)+'  构建 '+version(app,'CFBundleVersion'))
add('Luma 安装版',version('/Applications/Codex Luma.app'))
add('安装版监测器与当前窗口关联',monitored?'是':unknown)
add('当前用户的 Codex 主进程数',table?clients.length:unknown)
add('Skydive 主进程数',table?sky.length:unknown)
add('Skydive 随附版',version(app+'/Contents/Resources/Skydive.app'))
add('Skydive 本地副本',version(root+'/skydive/Skydive.app'))
add('Skydive 运行版',sky.length===1?version(sky[0].exe.split('/Contents/MacOS/Skydive')[0]):unknown)
add('2  桌面端现有状态')
const values=await panel().catch(()=>null)
add('Luma 账号提示',['ChatGPT 账号已匹配','ChatGPT 账号待同步','ChatGPT 未登录'].includes(values?.[0])?values[0]:unknown)
add('Skydive 页面开关',['已开启','已关闭','待确认'].find(v=>values?.[1]==='Skydive 页面开关 · '+v)||unknown)
add('Codex 主窗口下的服务进程数',client?servers.length:unknown)
add('第三方 API 路由参数',servers.length?servers.every(s=>s.includes('/luma-routes/')&&s.includes('env_key="LUMA_ROUTE_KEY_'))?'全部检出':'未全部检出':unknown)
add('启动参数 requires_openai_auth',consensus(/\.requires_openai_auth=(true|false)\b/))
add('默认模型地址限制',servers.length?servers.every(s=>s.includes('openai_base_url="file:///dev/null"'))?'全部检出':'未全部检出':unknown)
add('3  登录文件与配置')
add('检查目录来源',launch?'由运行中的模型目录推断':roots.length>1?'多个目录，以下仅查终端目录':'未识别运行目录，以下仅查终端目录')
add('检查目录',root===standard?'默认 ~/.codex':'自定义（路径已隐藏）')
add('与终端默认或指定目录一致',launch?yes(root===shell):unknown)
const cfg=read(root+'/config.toml')
const store=cfg?.split(/^\s*\[/m)[0].match(/^\s*cli_auth_credentials_store\s*=\s*["'](file|keyring|auto|ephemeral)["']/m)
add('凭据存储顶层配置',cfg===null?'无配置或不可读':store?.[1]||'未见明确设置')
add('auth.json',authType(read(root+'/auth.json')))
try{add('认证文件修改时间',stamp(fs.lstatSync(root+'/auth.json').mtimeMs))}catch{}
add('Skydive 实际登录身份','未直接查询，不触发认证或刷新')
add('4  最近 15 分钟，每类最多列出最后 10 条')
add('Codex 登录日志',summarize(read(root+'/log/codex-login.log',true)))
const pred='(process == "Skydive" OR process == "SkydiveHelper" OR process == "codex") AND (eventMessage CONTAINS[c] "login" OR eventMessage CONTAINS[c] "auth" OR eventMessage CONTAINS[c] "credential" OR eventMessage CONTAINS[c] "app-server")'
add('系统日志（Skydive 与 Codex）',summarize(run('/usr/bin/log',['show','--last','15m','--style','ndjson','--info','--predicate',pred],10000),true))
add('说明：页面开关、账号匹配和令牌交换成功均不能单独证明 Skydive 已登录。')
const report=lines.join('\n')+'\n'
console.log(report)
const name='Skydive-check-'+now+'.txt'
const work=home+'/Work/Agents/Codex'
const file=path.join(fs.existsSync(work)?work:home,name)
try{
  fs.writeFileSync(file,report,{flag:'wx',mode:0o600})
  console.log('报告已保存到 ~'+file.slice(home.length)+'，只需分享该 TXT 文件。')
  run('/usr/bin/open',['-R',file])
}catch{console.log('未能保存文件，请复制上方诊断报告。')}
JS
if (( $? != 0 )); then
  print '诊断未完成，请确认 ChatGPT 客户端版本及安装目录。未输出原始错误，以免泄露个人信息。'
  exit 1
fi
