import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,appendFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {traceReader} from '../windows-mock/mock.mjs'

test('D3 reports separate bridge phases once and drops unexpected text',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mock-bridge-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const messages=[],poll=traceReader(dir,line=>messages.push(line))
  const file=join(dir,'bridge-1-MAIN.trace')
  writeFileSync(file,'BEGIN\nprivate-data\nFIRST_OUT')
  writeFileSync(join(dir,'bridge-2-RPC.trace'),'EMPTY\n')
  writeFileSync(join(dir,'bridge-invalid-PRINT.trace'),'BEGIN\n')
  poll();poll()
  assert.deepEqual(messages.sort(),['BRIDGE 1 MAIN BEGIN','BRIDGE 2 RPC EMPTY'])
  appendFileSync(file,'PUT\nCHILD_EXIT_78\nIO_32 extra\n');poll();poll()
  assert.deepEqual(messages.slice(2),['BRIDGE 1 MAIN FIRST_OUTPUT','BRIDGE 1 MAIN CHILD_EXIT_78'])
})
