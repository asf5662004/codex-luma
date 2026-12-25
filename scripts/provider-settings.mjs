import {execFileSync} from 'node:child_process'
import {endpoint,models} from './providers.mjs'
import {routeForm,routeKey,selectRoute} from './route-profiles.mjs'
export async function configure(kind,form){
  if(kind==='reload')return {state:routeForm()}
  if(kind==='restore'||kind==='adopt'){
    selectRoute(kind,form.version)
    return {saved:true}
  }
  if(kind==='reveal')return {revealed:routeKey(form.url)}
  if(kind==='copy'){
    const key=form.key.trim()||routeKey(form.url)
    try{execFileSync('/usr/bin/pbcopy',[],{input:key,stdio:['pipe','ignore','ignore']})}
    catch{throw Error('复制失败，请重试')}
    return {notice:'API Key 已复制到剪贴板'}
  }
  if((kind==='save'||kind==='list')&&form.mode==='proxy'){
    const initial=routeForm()
    if(form.version!==undefined&&form.version!==initial.version)throw Error('配置已变化，请重新加载设置')
    const url=endpoint(form.url),key=form.key?.trim()||routeKey(url)
    const ids=await models(url,key)
    const options={url,key,ids,model:form.model}
    if(kind==='list')return {ids:options.ids}
    if(!options.ids.includes(form.model))return {ids:options.ids,error:'所选模型已下架，请重新选择'}
    selectRoute('save',form.version,options)
  }else throw Error('操作无效')
  return {saved:true}
}
