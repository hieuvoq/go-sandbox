import {execFileSync} from 'node:child_process'
import {copyFileSync,cpSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const here = fileURLToPath(new URL('.',import.meta.url))
const repo = resolve(here,'../..')
const target = resolve(process.argv[2])
// CI builds this part in isolation, before attaching the private packs.
const study = process.argv[3] === '--app-only' ? null : resolve(process.argv[3])
if(target===repo || target.startsWith(repo+'/') || target.startsWith(repo+'\\')) throw Error('Stage outside the Git checkout')
const tmp = mkdtempSync(join(tmpdir(),'go-vercel-'))
try {
  for (const name of readdirSync(repo).filter(f=>f==='go.mod'||f==='go.sum'||(f.endsWith('.go')&&!f.endsWith('_test.go')))){
    const src=readFileSync(join(repo,name),'utf8')
    writeFileSync(join(tmp,name), name==='main.go'?src.replace('func main() {','func localMain() {'):src)
  }
  // Only the public UI goes under public/. The API needs a placeholder for go:embed.
  mkdirSync(join(tmp,'web','dist'),{recursive:true})
  writeFileSync(join(tmp,'web','dist','index.html'),'')
  copyFileSync(join(here,'api.go.txt'),join(tmp,'gateway.go'))
  for (const sub of ['api','private','public']) mkdirSync(join(target,sub),{recursive:true})
  if(process.env.BUILD_WITH_DOCKER==='1') {
    execFileSync('docker',['run','--rm','-v',tmp+':/src','-w','/src','golang:1.25-alpine',
      'sh','-ec', 'apk add --no-cache build-base && CGO_ENABLED=1 go build -trimpath -ldflags="-s -w -linkmode external -extldflags -static" -o backend .'],{stdio:'inherit'})
    copyFileSync(join(tmp,'backend'),join(target,'private','backend'))
  } else {
    execFileSync('go',['build','-trimpath','-ldflags=-s -w -linkmode external -extldflags -static','-o',join(target,'private','backend'),'.'],{
      cwd:tmp,stdio:'inherit',env:{...process.env,GOOS:'linux',GOARCH:'amd64',CGO_ENABLED:'1',CC:process.env.LINUX_CC||'gcc'}
    })
  }
  if(study) for(const suffix of ['.local.json','.learning.local.json','.learning.local.pdf']) for(const stem of ['course','course.en']){
    const name=stem+suffix
    copyFileSync(join(study,name),join(target,'private',name))
  }
  copyFileSync(join(here,'launch.sh'),join(target,'private','launch.sh'))
  cpSync(join(repo,'web','dist'),join(target,'public'),{recursive:true})
  for(const file of ['api/index.mjs','vercel.json','package.json','package-lock.json']){
    copyFileSync(join(here,file),join(target,file))
  }
} finally {rmSync(tmp,{recursive:true,force:true})}
