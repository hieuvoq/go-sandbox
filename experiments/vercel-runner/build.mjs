import {execFileSync} from 'node:child_process'
import {copyFileSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const dir = fileURLToPath(new URL('.',import.meta.url))
const root = resolve(dir,'../..')
const tmp = mkdtempSync(join(tmpdir(),'runner-bench-'))
const local = process.argv.includes('--local')
try {
  for (const name of ['runner.go','lessons.go']) copyFileSync(join(root,name),join(tmp,name))
  copyFileSync(join(dir,'probe.go.txt'),join(tmp,'probe.go'))
  const out = join(dir,local ? (process.platform==='win32'?'probe.exe':'probe-local') : 'probe-linux')
  execFileSync('go',['build','-trimpath','-o',out,'probe.go','runner.go','lessons.go'],{
    cwd:tmp,stdio:'inherit', env:{...process.env,CGO_ENABLED:'0',...local?{}:{GOOS:'linux',GOARCH:'amd64'}}
  })
  if(local) for(const mode of ['play','tests','postgres']){
    console.log(mode)
    execFileSync(out,[mode],{stdio:'inherit'})
  }
} finally { rmSync(tmp,{force:true,recursive:true}) }
