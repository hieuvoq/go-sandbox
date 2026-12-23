import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'

const bin = fileURLToPath(new URL(process.platform==='win32'?'probe.exe':'probe-local', import.meta.url))
const staged=resolve(process.argv[2])
const work=mkdtempSync(join(tmpdir(),'go-smoke-'))
async function request(path,body){
  const child=spawn('docker',['run','--rm','-i','--network','none','--read-only','--tmpfs','/tmp:rw,exec,nosuid,nodev',
    '-v',staged+':/app:ro','-v',work+':/progress','-w','/app','--entrypoint','sh','golang:1.25-alpine',
    '-ec','cp private/backend /tmp/api && chmod 700 /tmp/api && /tmp/api /progress/test.sqlite'],{stdio:['pipe','pipe','inherit']})
  const ended=once(child,'close')
  child.stdin.write(JSON.stringify({Path:'/api/'+path,Method:body?'POST':'GET',Body:body})+'\n')
  let result
  for await(const line of createInterface({input:child.stdout})){
    const response=JSON.parse(line)
    if(response.execute){
      const r=JSON.parse(execFileSync(bin,['submit'],{input:JSON.stringify(response.execute)}))
      child.stdin.end(JSON.stringify({Result:r})+'\n')
    }else{
      assert.equal(response.status,200)
      const data=Buffer.from(response.body,'base64')
      result=response.type==='application/pdf'?data.subarray(0,5).toString():JSON.parse(data)
    }
  }
  assert.equal((await ended)[0],0)
  console.log('pass',path)
  return result
}
try {
  const state=await request('state')
  for(const lang of ['vi','en']){
    const course=(await request('course?lang='+lang)).course
    assert.equal(course.Weeks.length,24)
    assert.equal(course.Weeks.flatMap(x=>x.Questions).length,300)
    const guide=(await request('learning?lang='+lang)).guide
    assert.equal(guide.Chapters.length,15)
    assert.equal(await request('learning/pdf?lang='+lang),'%PDF-')
  }
  const play={Code:'package main\nimport "fmt"\nfunc main(){fmt.Println(6*7)}'}
  await request('play/save',play)
  assert.equal((await request('state')).progress.play.Draft.Code,play.Code)
  assert.equal((await request('play/run',play)).Result.Output.trim(),'42')
  const cursor=state.lessons.find(l=>l.ID==='cursor')
  const fixed=cursor.Starter.replace('e.Block > c.Block','e.Block > c.Block || e.Block == c.Block && e.Index > c.Index')
  assert.deepEqual((await request('cursor/run',{Code:fixed})).Result.Cases,Array(5).fill('pass'))
  assert.equal((await request('cursor/history'))[0].Result.Pass,true)
}finally{
  rmSync(work,{recursive:true,force:true})
}
