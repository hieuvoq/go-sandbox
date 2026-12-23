import {Sandbox} from '@vercel/sandbox'
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {performance} from 'node:perf_hooks'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const region=process.env.BENCH_REGION || 'sin1'
const snapshotFile='snapshot.local'
const elapsed=t=>Math.round(performance.now()-t)
const results='results.jsonl'
function record(r){
  console.log(JSON.stringify(r))
  appendFileSync(results,JSON.stringify(r)+'\n')
}
async function run(vm,cmd) {
  const result=await vm.runCommand({cmd:'bash',args:['-euc',cmd],sudo:true})
  const [out,err]=await Promise.all([result.stdout(),result.stderr()])
  if (result.exitCode!==0) throw new Error((out+'\n'+err).slice(-2100))
  return out.trim()
}
async function setup(vm,row) {
  const files=['Dockerfile','pg-start','run.sh'].map(f=>({path:f,content:Buffer.from(readFileSync('../../sandbox/'+f,'utf8').replaceAll('\r\n','\n'))}))
  files.push({path:'probe.gz',content:gzipSync(readFileSync('probe-linux'))},{path:'docker.sh',content:readFileSync('docker.sh')})
  const t=performance.now()
  await vm.writeFiles(files)
  row.uploadMs=elapsed(t)
  let start=performance.now()
  await run(vm,`
    install -d /opt/runner/sandbox
    cp Dockerfile pg-start run.sh /opt/runner/sandbox/
    cp docker.sh /opt/runner/
    gzip -dc probe.gz > /opt/runner/probe
    chmod 755 /opt/runner/probe /opt/runner/sandbox/pg-start
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -q >/tmp/apt.log 2>&1 || { tail -n 12 /tmp/apt.log;exit 1; }
    apt-get install -y --no-install-recommends docker.io >>/tmp/apt.log 2>&1 || { tail -n 12 /tmp/apt.log;exit 1; }
    command -v docker || apt-get install -y docker-cli
    docker --version
    apt-get clean
  `)
  row.installMs=elapsed(start)
  console.log('Docker installed',row.installMs)
  start=performance.now()
  const report=await run(vm,'bash /opt/runner/docker.sh build')
  row.imageBuildMs=elapsed(start)
  row.image=report.split('\n').at(-1)
  console.log('Runner built',row.imageBuildMs)
}
async function measure(kind, snapshotId) {
  const bootstrap=kind==='bootstrap'
  let snapped=false
  const row={time:new Date().toISOString(),kind}
  const begin=performance.now()
  const vm=await Sandbox.create({region,resources:{vcpus:2},persistent:false,
    timeout:bootstrap?600000:90000,
    ...bootstrap?{image:'vercel/sandbox/ubuntu:latest',architecture:'amd64'}:
      {source:{type:'snapshot',snapshotId},networkPolicy:'deny-all'}
  })
  row.createMs=elapsed(begin)
  const session=vm.currentSession()
  Object.assign(row,{session:session.sessionId,vcpus:session.vcpus,memoryMB:session.memory,region:session.region})
  console.log(kind,'created',row.createMs,'ms',row.region)
  try {
    if(bootstrap) {
      await setup(vm,row)
      const before=performance.now()
      const snap=await vm.snapshot({expiration:process.env.KEEP_RUNNER==='1'?0:3600000})
      snapped=true
      row.snapshotMs=elapsed(before)
      row.sizeBytes=snap.sizeBytes
      writeFileSync(snapshotFile,snap.snapshotId,{mode:0o600})
    } else {
      const before=performance.now()
      const out=await run(vm,'set -- '+kind+'\n'+readFileSync('launch.sh','utf8'))
      row.responseMs=elapsed(begin)
      row.commandMs=elapsed(before)
      row.dockerMs=Number(out.match(/DOCKER_MS=(\d+)/)?.[1])
      const result=JSON.parse(out.split('\n').at(-1))
      if(!result.Pass) throw Error('Runner validation failed')
      row.output=result.Output.trim()
      row.runMs=result.Millis
    }
    row.pass=true
  } finally {
    if (!snapped) await vm.stop()
    row.endToEndMs=elapsed(begin)
    row.cpuMs=session.activeCpuUsageMs
    row.durationMs=session.duration
    row.network=session.networkTransfer
    if(row.cpuMs==null||row.durationMs==null){
      for(let i=0;i<3;i++) {
        await delay(1200)
        const {sessions}=await vm.listSessions({limit:2})
        const s=sessions.find(s=>s.id===row.session)
        if(s?.activeCpuDurationMs!=null) {
          row.cpuMs=s.activeCpuDurationMs
          row.durationMs=s.duration
          row.network=s.networkTransfer
          break
        }
      }
    }
    if(row.durationMs!=null)row.gbHours=row.memoryMB/1024*row.durationMs/3600000
    record(row)
  }
}
async function main(){
  const mode=process.argv[2]
  if(mode==='prepare') return measure('bootstrap')
  if(mode!=='test') throw Error('Expected prepare or test')
  const id=readFileSync(snapshotFile,'utf8')
  const count=Number(process.argv[3]||1)
  if(!Number.isInteger(count)||count<1||count>5) throw Error('Use 1–5 iterations')
  for(let i=0;i<count;i++) for(const kind of ['play','tests','postgres']) await measure(kind,id)
}
main().catch(err=>{console.error(err.message);process.exitCode=1})
