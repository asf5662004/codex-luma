from pathlib import Path
import sys,hashlib,zipfile
src=Path(__file__).resolve().parent
original=Path(sys.argv[1]); dest=Path(sys.argv[2]);dest.mkdir(exist_ok=False)
assert hashlib.sha256(original.read_bytes()).hexdigest()=='c50ee3fc9f00a56fbc613c57de05c94121b40d32b1eae0c0f1cd1ba7d250a456'
with zipfile.ZipFile(original) as z:
    for name in z.namelist():
        if name in ['CodexLuma.exe','mock.mjs','engine/node.exe','engine/runtime.mjs','engine/route.mjs','engine/startup.mjs','engine/scripts/toml/index.cjs'] or 'LICENSE' in name or 'NOTICES' in name:z.extract(name,dest)
    cmd=z.read('后端自检.cmd')
(dest/'diagnose.cmd').write_bytes(cmd.replace(b'"%~dp0engine',b'echo DIAG MOCK D1 - policy read only\r\n"%~dp0engine'))
# Historical D1 diagnostic uses the direct path from the frozen 05 MOCK ZIP.
check=(src/'check.mjs').read_text().replace('import {prepare}', 'import {bundledCli,prepare}')
check=check[:check.index('    if(!cli){')]+"    cli??=bundledCli(discover().exe)\n"+check[check.index("    console.log('DIAG DISCOVER OK')"):]
(dest/'check.mjs').write_text(check)
p=dest/'engine/route.mjs';s=p.read_text();
def edit(old,new):
    global s
    assert s.count(old)==1,old
    s=s.replace(old,new)
edit("join(homedir(),'.codex')){", "join(homedir(),'.codex'),mark=()=>{}){\n  mark('CONFIG')")
for token,label in [('const result=serverArguments','ARGUMENTS'),('const isolated=mkdtempSync','TEMP_DIR'),('const data=execFileSync','BUNDLED_MODELS'),('const {models}=JSON.parse','MODEL_JSON'),('const base=models.find','MODEL_TEMPLATE'),('writeFileSync(tmp','CATALOG_WRITE'),('renameSync(tmp','CATALOG_MOVE')]:edit(token,"mark('"+label+"');"+token)
edit('}finally{rmSync(isolated,{recursive:true,force:true})}',"}finally{try{rmSync(isolated,{recursive:true,force:true})}catch(e){mark('TEMP_CLEANUP');throw e}}")
p.write_text(s)
p=dest/'mock.mjs';s=p.read_text();s=s[:s.index('  console.log(`READY')]+"  process.exit(64)\n}\n"+s[s.index('if(process.argv[1]'):];edit('async function run(){',"async function run(){\n  if(process.argv[2]!=='--check')process.exit(64)");p.write_text(s)
(dest/'README.txt').write_text('05 MOCK D1 | 仅诊断策略读取。单独解压，双击 diagnose.cmd。无需登录，不运行桌面或模型对话。仅反馈 DIAG 行，不发送整个窗口、日志或目录。按任意键结束后可删除本次解压目录。切勿覆盖原 05 或 MOCK。',encoding='utf-8-sig')
archive=dest.with_suffix('.zip')
with zipfile.ZipFile(archive,'x',compression=zipfile.ZIP_DEFLATED) as z:
    for f in sorted(dest.rglob('*')):
        if f.is_file():z.write(f,f.relative_to(dest).as_posix())
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
    z.extractall(dest.parent/'verified')
with Path(str(archive)+'.sha256').open('x') as f:f.write(hashlib.sha256(archive.read_bytes()).hexdigest()+'  '+archive.name+'\n')
