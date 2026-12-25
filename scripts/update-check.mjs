const stable=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const defaultFeed='https://github.com/asf5662004/codex-luma/releases/latest/download/appcast.xml'
const releaseBase='https://github.com/asf5662004/codex-luma/releases/tag/v'

export function compareVersion(a,b){
  const pa=String(a??'').replace(/^v/,'').split('.').map(Number)
  const pb=String(b??'').replace(/^v/,'').split('.').map(Number)
  for(let i=0;i<3;i++){
    if(pa[i]!==pb[i])return pa[i]<pb[i]?-1:1
  }
  return 0
}

export function parseAppcast(xml){
  if(typeof xml!=='string')return null
  const shortMatches=[...xml.matchAll(/<sparkle:shortVersionString>\s*([^<\s]+)\s*<\/sparkle:shortVersionString>/gi)].map(m=>m[1])
  const raw=shortMatches.length?shortMatches:[...xml.matchAll(/<sparkle:version>\s*([^<\s]+)\s*<\/sparkle:version>/gi)].map(m=>m[1])
  const versions=raw.map(v=>v.replace(/^v/,'')).filter(v=>stable.test(v)).sort(compareVersion)
  return versions.at(-1)??null
}

export async function checkForUpdate(currentVersion,options={}){
  const feedUrl=options.feedUrl??defaultFeed
  const timeoutMs=options.timeoutMs??8000
  const fetchImpl=options.fetchImpl??fetch
  const current=String(currentVersion??'').replace(/^v/,'')
  if(!stable.test(current))return {available:false,checked:false,error:'当前版本无效'}
  try{
    const res=await fetchImpl(feedUrl,{signal:AbortSignal.timeout(timeoutMs)})
    if(!res.ok)return {available:false,checked:false,error:'检查更新失败（HTTP '+res.status+'）'}
    const latest=parseAppcast(await res.text())
    if(!latest)return {available:false,checked:true,version:null,notesUrl:null}
    if(compareVersion(latest,current)>0){
      return {available:true,checked:true,version:'v'+latest,notesUrl:releaseBase+latest}
    }
    return {available:false,checked:true,version:'v'+latest,notesUrl:null}
  }catch{
    return {available:false,checked:false,error:'无法连接 GitHub，请检查网络后重试'}
  }
}
