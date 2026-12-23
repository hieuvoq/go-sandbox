import {Sandbox} from '@vercel/sandbox'
import {get,put,BlobPreconditionFailedError} from '@vercel/blob'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdtemp,readFile,writeFile,copyFile,chmod,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'

const dbKey = 'study/progress.sqlite'
const region = 'sin1'
const snapshotId = process.env.RUNNER_SNAPSHOT_ID
const security = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}

async function run(job){
  const vm = await Sandbox.create({source:{type:'snapshot',snapshotId},region,
    persistent:false,resources:{vcpus:2},timeout:55000,networkPolicy:'deny-all'})
  try {
    await vm.writeFiles([{path:'job.json',content:Buffer.from(JSON.stringify(job))}])
    const launch = await readFile(join(process.cwd(),'private','launch.sh'),'utf8')
    const cmd = await vm.runCommand({cmd:'bash',args:['-euc','{ '+launch+' } <job.json','runner','submit'],sudo:true})
    if(cmd.exitCode!==0) throw Error('Runner failed')
    return JSON.parse((await cmd.stdout()).trim().split('\n').at(-1))
  } finally {
    await vm.stop()
  }
}

// The Go process handles exactly one API request in an isolated temp directory.
// Its only runner RPC carries the lesson's tests, submitted code and stdin.
async function callBackend(dir,db,request,runOnce){
  const child=spawn(join(dir,'backend'),[db],{env:{TZ:'Asia/Ho_Chi_Minh'},timeout:75000,stdio:['pipe','pipe','ignore']})
  const done=once(child,'close').catch(()=>[-1])
  child.stdin.on('error',()=>{})
  const lines=createInterface({input:child.stdout})
  let response
  try{
    child.stdin.write(JSON.stringify(request)+'\n')
    for await(const line of lines){
      const msg=JSON.parse(line)
      if(msg.execute){
        const result=await runOnce(msg.execute)
        child.stdin.end(JSON.stringify({Result:result})+'\n')
      } else response=msg
    }
    if((await done)[0]!==0 || !response)throw Error('Go backend unavailable')
    return response
  } finally {
    if(child.exitCode===null) child.kill()
    await done
  }
}

async function handle(request) {
  const dir=await mkdtemp(join(tmpdir(),'gosb-'))
  try{
    const bin=join(dir,'backend')
    await copyFile(join(process.cwd(),'private','backend'),bin)
    await chmod(bin,0o700)
    const modifying=request.Method==='POST' && !request.Path.split('?')[0].endsWith('/format')
    const readDb = modifying || !/^\/api\/learning(\/pdf)?(\?|$)/.test(request.Path)
    let execution
    const runOnce=job=>execution??=run(job)
    for(let i=0;i<4;i++){
      const db=join(dir,i+'.sqlite')
      const source=readDb ? await get(dbKey,{token:process.env.BLOB_READ_WRITE_TOKEN,access:'private',useCache:false,headers:{'Accept-Encoding':'identity'}}) : null
      if(readDb && !source) throw Error('Missing progress store')
      if(source && (!source.blob.etag || source.blob.etag.startsWith('W/'))) throw Error('Invalid store version')
      if(source) await writeFile(db,Buffer.from(await new Response(source.stream).arrayBuffer()),{mode:0o600})
      const reply=await callBackend(dir,db,request,runOnce)
      if(modifying && reply.status===200){
        try{
          await put(dbKey,await readFile(db),{token:process.env.BLOB_READ_WRITE_TOKEN,access:'private',addRandomSuffix:false,ifMatch:source.blob.etag,contentType:'application/octet-stream'})
        }catch(err){
          if(err instanceof BlobPreconditionFailedError) continue
          throw err
        }
      }
      return reply
    }
    throw Error('Progress changed concurrently')
  }finally{
    await rm(dir,{recursive:true,force:true})
  }
}

export default async function handler(req,res) {
  for(const [k,v] of Object.entries(security)) res.setHeader(k,v)
  const {method,headers:h}=req
  if(!['GET','POST'].includes(method)||h['x-local-sandbox']!=='1'||(h['sec-fetch-site']&&h['sec-fetch-site']!=='same-origin')||
    (method==='POST' && (h.origin!=='https://'+h.host||h['content-type']!=='application/json'))){
    return res.status(403).end('Same-origin requests only.')
  }
  const url=new URL(req.url,'https://'+h.host)
  const path=url.pathname
  if(!/^\/api\/[a-zA-Z0-9._-]+(\/[a-zA-Z0-9_-]+)?$/.test(path)) return res.status(404).end()
  if(path==='/api/docker' && method==='GET')return res.status(200).json(Boolean(snapshotId))
  try {
    const body=method==='POST'?req.body:null
    if(JSON.stringify(body).length>524288) return res.status(413).end()
    const reply=await handle({Path:path+url.search, Method:method, Body:body})
    if(reply.attachment) res.setHeader('Content-Disposition',reply.attachment)
    res.setHeader('Content-Type',reply.type||'application/octet-stream')
    return res.status(reply.status).end(Buffer.from(reply.body||'','base64'))
  }catch(err){
    console.error('Request failed',path,err.constructor.name,err.statusCode||err.code||'')
    return res.status(503).end('Study service unavailable. Please retry.')
  }
}
