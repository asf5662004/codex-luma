import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {app,clientPid,identity} from '../runtime.mjs'

const path=app+'/Contents/MacOS/ChatGPT'
test('只识别同一个 macOS 用户的客户端主进程',()=>{
  const table=`  501  91 ${path}
  502  92 ${path}
  502  93 ${path} Helper
  502  94 /tmp${path}`
  assert.equal(clientPid(table,501),'91')
  assert.equal(clientPid(table,502),'92')
  assert.equal(clientPid(table,503),undefined)
  assert.throws(()=>clientPid(table+'\n502 95 '+path,502),/多个/)
})
test('身份检查拒绝其他用户并兼容现有监测器时间戳',{skip:process.platform!=='darwin'},()=>{
  const expected=execFileSync('/bin/ps',['-p',String(process.pid),'-o','lstart=,comm='],{encoding:'utf8'}).trim()
  assert.equal(identity(process.pid),expected)
  if(process.getuid()!==0)assert.equal(identity(1),'')
})

import {switchOnce} from '../startup.mjs'
test('A 仅自动切换受控启动，B 和未知来源需要确认，异常时不重新启动',async()=>{
  const base={mode:'auto',instances:1,ownedLaunch:true}
  for(const [options,expected] of [
    [{},'quit start'],[{mode:'ask'},'ask quit start'],[{ownedLaunch:false},'ask quit start'],
    [{mode:'ask',cancel:true},'ask'],[{changed:true},''],[{conflict:true},'quit'],
    [{existing:true},''],[{busy:true},''],[{exempt:true},''],[{instances:2},''],[{enhanced:true},''],[{mode:'off'},'']
  ]){
    const calls=[]
    await switchOnce({...base,...options},{
      confirm(){calls.push('ask');return !options.cancel},sameInstance:()=>!options.changed,
      quit(){calls.push('quit')},empty:()=>!options.conflict,start(){calls.push('start')}
    })
    assert.equal(calls.join(' '),expected)
  }
  await assert.rejects(switchOnce(base,{sameInstance:()=>true,quit(){throw Error('refused')}}),/refused/)
})

import {bindUpgrade,showUpgrade} from '../theme/bridge.mjs'
import {runInNewContext} from 'node:vm'
test('启动设置仅对安装版显示，点击仅请求固定设置入口',async()=>{
  for(const installed of [true,false]){
    let wake,reads=0
    const events=[],setting={},button={},group={querySelector:()=>setting}
    const host={querySelector:id=>({'#startup-group':group,'#upgrade':button}[id]||{})}
    const connection={
      refreshUsage:()=>reads++,
      send:async()=>{},
      evaluate(code){
        const {name}=this.upgradeBinding
        return runInNewContext(code,{document:{getElementById:()=>({shadowRoot:host})},
          window:{[Symbol.for('local.reader.usage')]:{connect(fn){wake=fn}},[name]:payload=>this.onBinding({name,payload})}})
      }
    }
    await bindUpgrade(connection,()=>events.push('upgrade'),installed?()=>events.push('settings'):undefined)
    const {name,token}=connection.upgradeBinding
    await showUpgrade(connection,'',false)
    connection.onBinding({name,payload:'wrong/usage'});assert.equal(reads,0)
    wake();assert.equal(reads,1)
    assert.equal(group.hidden,!installed)
    setting.onclick({isTrusted:false})
    connection.onBinding({name,payload:token+'/settings/extra'})
    connection.onBinding({name:'other',payload:token+'/settings'})
    assert.deepEqual(events,[])
    setting.onclick({isTrusted:true})
    button.onclick({isTrusted:true})
    assert.deepEqual(events,installed?['settings','upgrade']:['upgrade'])
  }
})
