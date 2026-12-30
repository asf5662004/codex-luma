import {quotaForecast} from './quota-forecast.mjs'
import {languageScript} from '../locales/catalog.mjs'
// 2026-12-15, local Codex Luma adaptation of Codex Prism bundle. GPL-3.0-only.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8')
const meta=JSON.parse(read('upstream.json'))
const scripts=Object.entries(meta.modules).filter(([name])=>!name.includes('mascot')).map(([name,sha])=>{
 const s=read('upstream/'+name)
 if(createHash('sha256').update(s).digest('hex')!==sha)throw Error(name)
 return s
})
const options={version:'v'+JSON.parse(read('../package.json')).version,image:null,blur:7,mascot:'off',aura:'balanced',spectrum:'neon',glow:true,ripples:true,conversation:true}
const args=[JSON.stringify(options).replaceAll('":','": ').replaceAll(',"',', "'),JSON.stringify(read('theme.css')),read('panel.js'),JSON.stringify(read('panel.css'))]
const local=quotaForecast.toString()+'\n'+languageScript()+'\n'+['panel-help','performance','quota-view','reset-calendar','dynamic-titles','thread-width','project-card','composer','predictions','role-memory','prompt-optimize','voice-history','metrics'].map(name=>read(name+'.js')).join('\n')
const code=read('render.js').split('\n')[0]+'\n(async()=>{\n'+local+'\n;'+scripts.join('\n;\n')+'\n;await ('+read('render.js')+')('+args.join(',')+');return "Codex Luma 已启用"})()'
writeFileSync(new URL('visual.js',import.meta.url),code)
