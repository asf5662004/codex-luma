import {homedir} from 'node:os'
import {existsSync} from 'node:fs'
import {execFile} from 'node:child_process'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

function invoke(data,signal){
  return new Promise((resolve,reject)=>{
    const child=execFile(join(import.meta.dirname,'..','CodexLuma.exe'),['--panel'],{
      windowsHide:!['login','logout','copy','reveal'].includes(data.kind),timeout:data.kind==='login'?960000:65000,maxBuffer:4194304,signal,encoding:'utf8'
    },(error,out)=>{
      if(error)return reject(Error('panel'))
      try{resolve(JSON.parse(out))}catch{reject(Error('panel'))}
    })
    child.stdin.on('error',()=>{})
    child.stdin.end(JSON.stringify(data)+'\n')
  })
}

// This function runs only in the verified desktop main page.
function install(name,token,state){
  const root=document.getElementById('cp-dock')?.shadowRoot
  const find=id=>root?.getElementById(id)
  const form=find('provider-form'),writing=find('writing')
  if(!form?.connect||!writing?.connectAssistant||typeof window[name]!=='function')return 'waiting'
  const send=(channel,payload)=>window[name](token+'/'+channel+'/'+JSON.stringify(payload))
  window[Symbol.for('local.reader.usage')]?.connect?.(()=>send('control',{kind:'usage'}))
  root.host?.connectLanguage?.(value=>send('control',{kind:'language',value}))
  find('reset-calendar')?.connectQuota?.(form=>send('control',{kind:'quota',form}))
  find('reset-calendar')?.connect?.(id=>send('control',{kind:'calendar',id}))
  find('startup-group').hidden=false
  find('startup').onclick=e=>{if(e.isTrusted)send('control',{kind:'settings'})}
  find('check-update').onclick=e=>{if(e.isTrusted)send('control',{kind:'update'})}
  find('startup-note').textContent='管理 Windows 托盘助手、登录启动与加载方式。'
  find('layout-note').textContent='拖动面板左边缘改变宽度。Alt+Shift+P 开关面板，Esc 收起。'
  find('prism').title='Codex Luma 设置 · Alt+Shift+P'
  const restart=find('provider-restart')
  restart.checked=state.askRestart!==false
  restart.onchange=e=>{
    if(!e.isTrusted||restart.disabled)return
    restart.disabled=true
    return send('control',{kind:'restartPreference',enabled:restart.checked})
  }
  form.preferenceSaved=(enabled,ok)=>{
    restart.disabled=false
    restart.checked=ok?enabled:!enabled
    find('restart-error').textContent=ok?'':'重启偏好保存失败，已恢复原值。'
  }
  find('restart-label').textContent='登录或更改主对话配置后询问是否重启'
  find('restart-note').textContent='重启前会再次询问，请先保存任务。'
  form.updateRoute=data=>{
    form.current=data
    const label=data.runningMode==='chatgpt'?'ChatGPT 账号':data.runningMode==='proxy'?'第三方 API':'原有配置'
    const detail=data.pending?'当前使用'+label+'，下次启动切换至'+(data.mainMode==='chatgpt'?'ChatGPT 账号':data.mainMode==='proxy'?'已保存的第三方 API':'原有配置')+'。':label+(data.runningMode==='proxy'?' · '+data.model:'')
    if(form.profile)form.updateAccount(form.profile)
    form.showRoute(data.pending?'waiting':data.runningMode,data.pending?'待重启':label,detail,data)
  }
  // The desktop language picker defaults to enabled, but its translation loader
  // defaults to disabled when anonymous sessions receive no language setting.
  const languageLayer='72216192'
  let fallback,expiry
  function clearLanguage(){
    if(!fallback)return
    const {client,original,wrapped,refresh,observer}=fallback
    fallback=null
    observer?.disconnect()
    clearTimeout(expiry)
    if(client.getLayer===wrapped){client.getLayer=original;refresh()}
  }
  // The workspace check renews this every 3.5 s. Also restore after a lost connection.
  function renew(){clearTimeout(expiry);expiry=setTimeout(clearLanguage,20000)}
  // A transport reconnect can reuse the same DOM with a fresh panel binding.
  form.clearLanguage?.()
  form.clearLanguage=clearLanguage
  form.keepLanguage=()=>{if(fallback)renew()}
  function anonymous(client){
    try{
      const user=client.getContext()?.user
      return user&&!user.userID&&!user.customIDs?.account_id
    }catch{return false}
  }
  function missing(layer){
    return layer?.name===languageLayer&&layer.__value&&typeof layer.get==='function'&&
      !Object.hasOwn(layer.__value,'enable_i18n')&&layer.get('enable_i18n',false)===false&&layer.get('enable_i18n',true)===true
  }
  // The compiled locale provider memoizes getLayer by client identity, not renderVersion.
  // Invalidate just that dependency when installing or removing the fallback.
  function invalidateLocale(main,client){
    let matched=false
    for(let f=main[Object.keys(main).find(k=>k.startsWith('__reactFiber'))];f;f=f.return){
      if(!Object.hasOwn(f.memoizedProps??{},'localeOverride'))continue
      for(const node of [f,f.alternate]){
        const rows=node?.updateQueue?.memoCache?.data
        if(!Array.isArray(rows))continue
        for(const row of rows){
          if(!Array.isArray(row)||row.length!==8||row[4]!==client||row[5]!==languageLayer||row[6]!==undefined)continue
          const layer=row[7]
          if(layer?.name!==languageLayer||!rows.some(r=>Array.isArray(r)&&r[0]===layer&&typeof r[1]==='boolean'))continue
          if(Object.isFrozen(row))continue
          row[4]=null
          matched=true
        }
      }
      if(matched)break
    }
    return matched
  }
  form.syncLanguage=()=>{
    try{
      if(form.current?.runningMode!=='proxy'||form.profile?.signedIn!==false||form.profile.error)return clearLanguage()
      const main=document.querySelector('#root main[data-app-shell-main-surface]')
      if(!main)return clearLanguage()
      // Match the mounted provider and its render counter before requesting a
      // refresh. Do not emit a global SDK update or change the user's locale.
      for(let f=main[Object.keys(main).find(k=>k.startsWith('__reactFiber'))];f;f=f.return){
        const value=f.memoizedProps?.value,client=value?.client,parent=f.return
        if(!client||typeof client.getLayer!=='function'||parent?.memoizedProps?.client!==client)continue
        const counter=parent.memoizedState
        if(value.isLoading!==false||!Number.isSafeInteger(value.renderVersion)||counter?.memoizedState!==value.renderVersion||
           typeof counter.queue?.dispatch!=='function'||!anonymous(client))break
        const original=fallback?.client===client?fallback.original:client.getLayer
        if(!missing(original.call(client,languageLayer,{disableExposureLog:true})))break
        if(fallback?.client===client&&client.getLayer===fallback.wrapped){
          // The provider can mount after the first workspace check.
          if(fallback.pending&&invalidateLocale(main,client)){
            fallback.pending=false
            counter.queue.dispatch(version=>version+1)
          }
          renew();return
        }
        clearLanguage()
        const refresh=()=>{
          const surface=document.querySelector('#root main[data-app-shell-main-surface]')??main
          const invalidated=invalidateLocale(surface,client)
          if(fallback?.wrapped===wrapped)fallback.pending=!invalidated
          counter.queue.dispatch(version=>version+1)
        }
        function wrapped(name,...args){
          const layer=original.call(this,name,...args)
          if(name!==languageLayer||!missing(layer)||!anonymous(client))return layer
          return {...layer,get:(key,...args)=>{
            if(key!=='enable_i18n'||fallback?.wrapped!==wrapped||!anonymous(client))return layer.get(key,...args)
            fallback.pending=false
            return true
          }}
        }
        const observer=typeof MutationObserver==='function'?new MutationObserver(()=>{if(!root.host.isConnected)clearLanguage()}):null
        observer?.observe(document.body,{childList:true})
        fallback={client,original,wrapped,refresh,observer}
        client.getLayer=wrapped
        renew()
        refresh()
        return
      }
      clearLanguage()
    }catch{clearLanguage()}
  }
  let workspace,workspaceRevision=0
  form.updateAccount=(profile,refresh=false)=>{
    form.profile=profile
    form.syncLanguage()
    let matched=false,gate='待确认'
    try{
      const instances=Object.values(window.__STATSIG__?.instances??{})
      if(instances.length===1&&instances[0].loadingStatus==='Ready'){
        const client=instances[0],{user,values}=client.getContext(),keys=values.evaluated_keys
        matched=!!user.userID&&!!user.customIDs?.account_id&&keys?.userID===user.userID&&keys?.customIDs?.account_id===user.customIDs.account_id
        if(user.email&&profile.email&&user.email.toLowerCase()!==profile.email.toLowerCase())matched=false
        const next=JSON.stringify([user.userID,user.customIDs?.account_id])
        if(workspace!==next){workspace=next;workspaceRevision++}
        const flag=client.getFeatureGate('codex-app-skydive',{disableExposureLog:true})
        if(matched&&['Network:Recognized','Bootstrap:Recognized'].includes(flag.details?.reason)&&typeof flag.value==='boolean')gate=flag.value?'已开启':'已关闭'
      }
    }catch{}
    const identity=JSON.stringify([matched,gate,workspaceRevision])
    if(refresh&&identity===form.lastIdentity)return
    form.lastIdentity=identity
    find('dev-gate').textContent='Skydive 页面开关 · '+gate+'。Windows 当前用户加密存储。'
    form.renderAccount({...form.current,...profile,matched,workspaceRevision})
    if(profile.signedIn){
      find('account-pill').textContent=matched?'页面身份已就绪':'待同步'
      if(!matched)find('account-hint').textContent='已登录，正在等待桌面身份同步。若尚未重启，请保存任务后通过 Luma 重启。'
    }
    if(profile.error){find('account-hint').hidden=false;find('provider-account').disabled=true;find('account-title').textContent='无法确认当前账号';find('account-hint').textContent='请检查官方客户端，或从托盘重新查询。'}
  }
  form.connect(state,payload=>send('provider',payload))
  writing.connectAssistant(payload=>send('assistant',payload))
  form.updateRoute(state)
  if(state.profile)form.updateAccount(state.profile)
  form.binding=name
  return 'connected'
}
export async function attachPanel(c,activeId='',request=invoke,official=false,verified=()=>false){
  const root=`document.getElementById('cp-dock')?.shadowRoot`
  // The existing workspace monitor calls this every 3.5 s. Never start a CLI per tick.
  if(c.panelName&&await c.evaluate(`(()=>{
    const form=${root}?.getElementById('provider-form')
    if(form?.binding!==${JSON.stringify(c.panelName)})return 'missing'
    if(form.profile?.signedIn)form.updateAccount(form.profile,true)
    else form.syncLanguage?.()
    return 'connected'
  })()`)==='connected')return
  const name=c.panelName??'lumaWindows'+randomUUID().replaceAll('-','')
  if(!c.panelName){await c.send('Runtime.addBinding',{name});c.panelName=name}
  c.stopPanel?.()
  const token=randomUUID(),jobs=new Map()
  const decorate=state=>({...state,...running,pending:official?state.mainMode!=='chatgpt':activeId!==state.version,runningMode:official?'chatgpt':activeId?'proxy':'native',
    issue:state.mainMode==='chatgpt'?'第三方 API 仅用于 AI 助手，主对话使用 ChatGPT。':'主对话修改下次启动生效。'})
  const initial=await request({kind:'state'})
  if(!initial.state)throw Error('无法读取设置')
  const running=activeId&&activeId===initial.state.version&&!official?{
    runningDisplayName:initial.state.displayName,runningModel:initial.state.model,runningHost:URL.canParse(initial.state.url)?new URL(initial.state.url).host:''
  }:{}
  let profileRevision=0
  c.stopPanel=()=>{c.refreshProfile=null;c.onBinding=null;for(const job of jobs.values())job.abort();jobs.clear()}
  c.onBinding=async event=>{
    if(c.closed||event.name!==name||typeof event.payload!=='string'||event.payload.length>260000)return
    const channel=['assistant','provider','control'].find(ch=>event.payload.startsWith(token+'/'+ch+'/'))
    if(!channel)return
    let data
    try{data=JSON.parse(event.payload.slice(token.length+channel.length+2))}catch{return}
    const {id,kind}=data??{},ai=channel==='assistant'
    if(channel==='control'){
      if(kind==='usage')return c.refreshUsage?.()
      if(kind==='language'){
        const {languageRequest}=await import(existsSync(join(import.meta.dirname,'theme/language.mjs'))?'./theme/language.mjs':'../theme/language.mjs')
        return languageRequest(c,data.value)
      }
      if(kind==='quota'&&event.payload.length<8192){
        const {sendQuota}=await import(existsSync(join(import.meta.dirname,'theme/bridge.mjs'))?'./theme/bridge.mjs':'../theme/bridge.mjs')
        return sendQuota(c,data.form)
      }
      if(kind==='calendar'){
        const {sendCalendar}=await import(existsSync(join(import.meta.dirname,'theme/reset-calendar.mjs'))?'./theme/reset-calendar.mjs':'../theme/reset-calendar.mjs')
        return sendCalendar(c,id)
      }
      if(['settings','update'].includes(kind))console.log('ui:'+kind)
      if(kind==='restartPreference'&&typeof data.enabled==='boolean'){
        const origin=c.onBinding
        let ok=false
        try{ok=(await request({kind,enabled:data.enabled})).askRestart===data.enabled}catch{}
        if(!c.closed&&origin===c.onBinding)await c.evaluate(`(()=>{const form=${root}?.getElementById('provider-form');if(form?.binding===${JSON.stringify(name)})form.preferenceSaved(${data.enabled},${ok});return 'ok'})()`).catch(()=>{})
      }
      return
    }
    if(ai?!/^[0-9a-f-]{36}$/.test(String(id))||typeof id!=='string':!Number.isSafeInteger(id))return
    if(ai&&kind==='cancel'){jobs.get(id)?.abort();return}
    if(!(ai?['test','optimize','role','project']:['list','save','probe','copy','reveal','login','logout','chatgpt','proxy','diagnose','diagnoseTest']).includes(kind)||typeof data.version!=='string'||jobs.has(id)||jobs.size>=3)return
    const controller=new AbortController();jobs.set(id,controller)
    try{
      let result
      try{
        if(ai&&kind==='role'){
          const {roleMemory}=await import(existsSync(join(import.meta.dirname,'scripts/role-memory.mjs'))?'./scripts/role-memory.mjs':'../scripts/role-memory.mjs')
          result=roleMemory(data)
        }else if(ai&&kind==='project'){
          const {projectContext}=await import(existsSync(join(import.meta.dirname,'scripts/project-context.mjs'))?'./scripts/project-context.mjs':'../scripts/project-context.mjs')
          result=await projectContext(data)
        }else if(kind==='diagnose'||kind==='diagnoseTest'){
          const {runDiagnostic}=await import(existsSync(join(import.meta.dirname,'scripts/diagnostics.mjs'))?'./scripts/diagnostics.mjs':'../scripts/diagnostics.mjs')
          const snapshot=async()=>{
            const {saved,active}=await request({kind:'diagnose'},controller.signal)
            if(!saved)throw Error('state')
            const valid=activeId&&active?.version===activeId&&verified()&&active.mainMode===(official?'chatgpt':'proxy')
            return {saved:{...saved,selectedId:saved.version},running:valid?{id:official?'chatgpt':activeId,displayName:active.displayName,url:active.url,model:active.model}:null}
          }
          result=await runDiagnostic(data,process.env.CODEX_HOME||join(homedir(),'.codex'),snapshot,async()=>{
            const reply=await request({kind:'diagnoseTest',version:data.version},controller.signal)
            if(!reply.tested)throw Error(reply.error||'probe')
          })
        }else result=await request(data,controller.signal)
      }catch{result={error:'本地服务未响应，请检查连接后重试。'}}
      if(controller.signal.aborted||c.closed)return
      if(result.profile)profileRevision++
      if(result.state){
        if(activeId===result.state.version&&!official)running.runningDisplayName=result.state.displayName
        result.state=decorate(result.state)
      }
      await c.evaluate(`(()=>{const root=${root},form=root?.getElementById('provider-form');
        if(form?.binding!==${JSON.stringify(name)})return 'closed'
        const reply=${JSON.stringify(result)}
        root.getElementById('${ai?'writing':'provider-form'}').receive(${JSON.stringify(id)},reply)
        if(reply.state)form.updateRoute(reply.state)
        if(reply.profile)form.updateAccount(reply.profile)
        return 'ok'})()`)
      if(!ai&&['login','logout','save','proxy','chatgpt'].includes(kind)&&!result.error&&!controller.signal.aborted&&!c.closed)console.log('ui:profile')
      if(!ai&&['login','save','proxy','chatgpt'].includes(kind)&&data.restart===true&&result.restart===true&&!result.error&&!controller.signal.aborted&&!c.closed)console.log('ui:restart')
    }catch{}finally{jobs.delete(id)}
  }
  const result=await c.evaluate(`(${install})(${JSON.stringify(name)},${JSON.stringify(token)},${JSON.stringify(decorate(initial.state))})`)
  if(result!=='connected')throw Error('面板未就绪')
  const origin=c.onBinding
  c.refreshProfile=async()=>{
    const revision=++profileRevision
    try{
      const {profile}=await request({kind:'profile'})
      if(c.closed||origin!==c.onBinding||revision!==profileRevision||!profile)return
      await c.evaluate(`(()=>{const form=${root}?.getElementById('provider-form');if(form?.binding===${JSON.stringify(name)})form.updateAccount(${JSON.stringify(profile)});return 'ok'})()`)
    }catch{}
  }
  if(request===invoke)void c.refreshProfile()
}
