"""Package a fresh stage.py build with UTF-8 ZIP names for Explorer."""
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile, ZIP_DEFLATED
import sys
build=Path(sys.argv[1]).resolve();root=build/'dist/Codex-Luma-windows-x64'
archive=root.with_name('Luma-MOCK-D3.zip')
assert (root/'后端自检.cmd').is_file() and (root/'启动模拟服务.cmd').is_file()
with ZipFile(archive,'x',compression=ZIP_DEFLATED) as z:
    for item in sorted(root.rglob('*')):
        name=item.relative_to(root)
        assert 'mock-data' not in name.parts and item.suffix not in ['.pem','.key','.crt','.dat','.pfx']
        if item.is_file():z.write(item,name.as_posix())
with ZipFile(archive) as z:
    assert z.testzip() is None
    for name in ['后端自检.cmd','启动模拟服务.cmd']:
        assert z.getinfo(name).flag_bits & 0x800
    z.extractall(build/'dist/final')
with Path(str(archive)+'.sha256').open('x') as f:f.write(sha256(archive.read_bytes()).hexdigest()+'  '+archive.name+'\n')
