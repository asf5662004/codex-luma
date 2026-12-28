import {readFileSync} from 'node:fs'
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
export function validateCatalog(zh,en){
  const slots=s=>JSON.stringify((s.match(/%@|\{[^{}]+\}/g)||[]).sort())
  for(const key of new Set([...Object.keys(zh),...Object.keys(en)])){
    const named=/^[a-z]+\.[a-zA-Z]+$/.test(key)
    const source=named?zh[key]:key,target=en[key]
    if(!source?.trim()||!target?.trim()||slots(source)!==slots(target))throw Error('Invalid translation: '+key)
  }
}
export function languageScript(){
  const zh=JSON.parse(read('zh-CN.json')),en=JSON.parse(read('en.json'))
  validateCatalog(zh,en)
  return `const lumaStrings=${JSON.stringify(en)},lumaChinese=${JSON.stringify(zh)};\n`+read('../theme/i18n.js')
}
