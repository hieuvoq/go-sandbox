const escape = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const fold = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ','d')
const pad = n => String(n).padStart(2, '0')
const source = (url, label) => {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return ''
    return `<a href="${escape(u.href)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${escape(label || u.hostname + ' · ' + (u.pathname.split('/').filter(Boolean).pop() || 'Docs').replace(/\.html?$/, '').replaceAll('_',' '))} ↗</a>`
  } catch { return '' }
}
export function sources(guide, id) {
  return `<div class="refLinks">${(guide?.Links?.[id] || []).map(u=>source(u)).join('')}</div>`
}
export function diagram(guide, id, lang='vi') {
  const figures = guide?.Figures
  if (!figures) return ''
  const fig = figures[id==='SD20'?'SD':id]
  if (!fig) return ''
  const vi = lang === 'vi'
  const note = vi ? fig.v : fig.e
  const row = line => `<div class="stepRow">${line.split(' → ').map(item=>`<span>${escape(item)}</span>`).join('<i aria-hidden="true">→</i>')}</div>`
  const bars = (items,total) => `<div class="chart">${items.map(([label,n])=>`<div><b>${label}</b><span style="width:${n*75/total}%"></span>${n} ms</div>`).join('')}</div>`
  let drawing = row(fig.steps)
  let caption = note
  if (id === 'CS') {
    drawing = `<div class="timeline">
      <b></b><b>0 – 20 ms</b><b>20 – 40 ms</b>
      <b>Worker A</b><span>RPC · 100</span><small>✓ 100</small>
      <b>Worker B</b><em>${vi?'Đợi khóa':'Waiting'}</em><span>RPC · 101</span></div>`
    caption = vi?'Ví dụ giữ mutex trong RPC. Hai lượt chờ 20 ms nối tiếp nhau dù có hai worker.':'Example with the lock held during RPC. Two workers still take two consecutive 20 ms intervals.'
  }
  if (id === 'CS01') {
    drawing='<div class="memoryMap"><span>Thread A · Stack A</span><span>Thread B · Stack B</span><b>↘ '+(vi?'Heap dùng chung':'Shared heap')+' ↙</b></div>'
  }
  if (id === 'SD' || id === 'SD20') {
    drawing = simulation('SD', vi)
    caption = ''
  }
  if (id === 'SRE') drawing = bars([['p50',40],['p95',120],['p99',380]],380)
  if (id === 'NET') drawing += bars([['DNS + TCP + TLS',90],['Pool',310],['SQL',40]],500)
  return `<figure class="studyFig"><figcaption>${escape(fig[lang])}</figcaption>${drawing}<small>${escape(caption)}</small>${id==='CS'?simulation('CS',vi):''}</figure>`
}

export function renderGuide(root, guide, cards, download, lang='vi', initial='') {
  const list = guide.Chapters
  const byId = new Map(cards.map(q => [q.ID,q]))
  const key = 'go.guide.' + guide.Slug
  function read(k,fallback) {
    try { return JSON.parse(localStorage.getItem(key+k)) ?? fallback } catch { return fallback }
  }
  function save(k,v) {
    try { localStorage.setItem(key+k,JSON.stringify(v)) } catch { /* offline storage is optional */ }
  }
  const done = new Set(read('.done',[]))
  const qids = ch => ch.Topics.flatMap(t=>t.Questions)
  const active = initial || read('.last','')
  let index = Math.max(0,list.findIndex(ch=>ch.ID===active || qids(ch).includes(active)))
  root.innerHTML = `<div class="bookTools"><button class="tocToggle">☰ Mục lục</button><input type="search" aria-label="Tìm bài hoặc mã câu hỏi" placeholder="Tìm bài, ví dụ DB05, cache, mutex…"><small></small>${download?'<button class="bookPDF">↓ PDF</button>':''}</div>
    <div class="bookGrid"><div class="bookList"></div><div class="bookPage" tabindex="-1"></div></div>`
  const find = s => root.querySelector(s)
  const input=find('input'), menu=find('.bookList'), page=find('.bookPage')
  if(download) find('.bookPDF').onclick=async e=>{
    try { await download() } catch { e.target.textContent='PDF unavailable' }
  }
  find('.tocToggle').onclick=()=>root.classList.toggle('showToc')
  function contents() {
    find('.bookTools small').textContent = done.size+' / '+list.length
    const term = fold(input.value.trim())
    menu.innerHTML = list.map((ch,i)=>{
      const matches = term ? qids(ch).filter(k=>fold(k+' '+byId.get(k).Prompt).includes(term)) : []
      if (term && !matches.length && !fold([ch.Title,ch.Hook,...ch.Topics.map(t=>t.Title+' '+t.Body)].join(' ')).includes(term)) return ''
      return `<button data-i="${i}" aria-current="${i===index}"><b>${done.has(ch.ID)?'✓':pad(i+1)}</b>${escape(ch.Title)}</button>`+
        matches.map(k=>`<button data-i="${i}" data-q="${escape(k)}"><b>${escape(k)}</b>${escape(byId.get(k).Prompt)}</button>`).join('')
    }).join('') || '<p>Không có kết quả</p>'
  }
  function select(i,id) {
    index=i
    const ch=list[i]
    save('.last',ch.ID)
    root.classList.remove('showToc')
    contents()
    const renderQuestion = k=>{
      const q=byId.get(k)
      return `<details class="bookQuestion" data-id="${escape(k)}"><summary>${q.Priority?'★ ':''}${escape(k)} · ${escape(q.Prompt)}</summary>
        ${diagram(guide,k,lang)}<p>${escape(q.Answer)}</p>${sources(guide,k)}
        <details><summary>${lang==='vi'?'Bài đọc đầy đủ':'Full reading'}</summary>${(q.Detail||'').split(/\n\n+/).map(part=>part.startsWith('## ')?'<h4>'+escape(part.slice(3))+'</h4>':'<p>'+escape(part)+'</p>').join('')}</details></details>`
    }
    page.innerHTML = `<div class="bookKicker">BÀI ${pad(i+1)}  /  ${escape(ch.ID)}  ·  VI  ·  ${qids(ch).length} CÂU HỎI</div>
      <h1>${escape(ch.Title)}</h1><p class="bookHook">${escape(ch.Hook)}</p>
      ${i===0 && guide.Intro?.length===2?'<p class="caseIntro"><b>'+escape(guide.Intro[0])+'</b><br>'+escape(guide.Intro[1])+'</p>':''}
      ${diagram(guide,ch.ID,'vi')}
      ${ch.Topics.map((t,j)=>`<h3>${pad(j+1)} · ${escape(t.Title)}</h3><p>${escape(t.Body)}</p>
      <div class="refLinks">${t.Sources.map(s=>source(s.URL,s.Label)).join('')}</div>
      <details class="questionSet"><summary>${t.Questions.length} câu hỏi liên quan · ${lang.toUpperCase()}</summary>${t.Questions.map(renderQuestion).join('')}</details>`).join('')}
      <section class="checkPoint"><strong>${escape(ch.Example)}</strong><p>${escape(ch.Explain)}</p>
      <details><summary>${escape(ch.Ask)}</summary><p>${escape(ch.Answer)}</p></details></section>
      <div class="bookEnd"><button data-move="-1" ${i===0?'disabled':''}>← Trước</button>
      <label><input type="checkbox" ${done.has(ch.ID)?'checked':''}> Đã học</label>
      <button data-move="1" ${i===list.length-1?'disabled':''}>Tiếp →</button></div>`
    page.querySelector('input').onchange=e=>{
      if(e.target.checked) done.add(ch.ID)
      else done.delete(ch.ID)
      save('.done',[...done])
      contents()
    }
    setupFigures(page)
    page.scrollTop=0
    const selected = menu.querySelector('[aria-current="true"]')
    if (selected && !input.value) selected.scrollIntoView({block:'nearest'})
    const match=[...page.querySelectorAll('[data-id]')].find(el=>el.dataset.id===id)
    if(match) {
      match.closest('.questionSet').open=true
      match.open=true
      match.scrollIntoView({block:'start'})
    }
  }
  menu.onclick=e=>{
    const button=e.target.closest('button[data-i]')
    if(button) select(+button.dataset.i,button.dataset.q)
  }
  page.onclick=e=>{
    const button=e.target.closest('button[data-move]')
    if(button) select(index+Number(button.dataset.move))
  }
  input.oninput=()=>{root.classList.add('showToc');contents()}
  select(index,initial)
}

// A deterministic teaching model. No job is submitted to the Go runner.
export function setupFigures(container) {
  for (const lab of container.querySelectorAll('[data-sim]')) {
    const vi = lab.lang === 'vi'
    const update = () => {
      const controls = [...lab.querySelectorAll('select')].map(el => el.value)
      const display = lab.querySelector('output')
      if (lab.dataset.sim === 'workers') {
        const [count,ms,scope] = controls
        const serial = 40 * Number(ms)
        const parallel = Math.ceil(40 / Number(count)) * Number(ms)
        const duration = scope==='inside' ? serial : parallel
        const bar = (title,time) => `<div><b>${title}</b><span style="width:${60*time/serial}%"></span>${time} ms</div>`
        display.innerHTML = `<div class="chart">${bar(vi?'Tuần tự':'Serial',serial)}${bar(vi?'Đã chọn':'Selected',duration)}</div>
          <strong>${(40000/duration).toFixed(1)} block/s · ${(serial/duration).toFixed(1)}×</strong>
          <p>${scope==='inside'?(vi?'Mỗi RPC giữ khóa đến khi trả về. Tăng worker chỉ làm dài hàng đợi.':'Only one RPC can run while the lock is held. Extra workers wait.'):(vi?'RPC có thể chạy song song. Giữ kết quả về sớm trong vùng đệm và commit theo thứ tự để không bỏ qua block.':'RPCs can overlap. Buffer early results and commit in order to avoid skipping a block.')}</p>`
      } else {
        const [mode] = controls
        display.innerHTML = ['A','B','C'].map((chain,i)=>{
          const state = mode === 'down' && i===0 ? ['RPC offline','Retry','next 101'] :
            mode === 'fork' && i===1 ? ['Reorg','Replay','next 85'] :
            ['RPC OK','Commit','next '+[102,89,214][i]]
          return `<div class="stepRow"><b>${chain}</b>${state.map(s=>`<span>${s}</span>`).join(' → ')}</div>`
        }).join('') + `<p>${vi?'Theo dõi checkpoint của từng chain. C vẫn tiến lên ngay cả khi A bị gián đoạn hoặc B phải đọc lại.':'Each chain owns its checkpoint. C progresses even when A stops or B must replay.'}</p>`
      }
    }
    lab.onchange = update
    update()
  }
}

function simulation(id, vi) {
  const options = (title,values) => `<label>${title} <select>${values.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></label>`
  const workers = id==='CS'
  return `<div data-sim="${workers?'workers':'chain'}" lang="${vi?'vi':'en'}">
  <div class="simControls">${workers?
    options('Workers',[[1,1],[2,2],[4,4],[8,8]])+
    options('RPC',[[20,'20 ms'],[2,'2 ms'],[50,'50 ms']])+
    options(vi?'Phạm vi khóa':'Lock scope',[['inside',vi?'Khóa cả RPC':'RPC inside'],['outside',vi?'Chỉ khóa ghi':'Commit only']]):
    options(vi?'Tình huống':'Scenario',[['down','A · RPC offline'],['fork','B · Reorg'],['ok','All online']])}</div>
  <output aria-live="polite"></output>
  <small>${workers?(vi?'Mô hình 40 block, RPC cùng thời lượng, bỏ qua chi phí ghi và lập lịch. Biểu đồ trên minh họa riêng hai worker giữ khóa 20 ms.':'Model of 40 equal RPCs with zero scheduling and write overhead. The example above illustrates two workers with a 20 ms lock.'): (vi?'Ba kịch bản độc lập, dữ liệu giả định.':'Independent simulated scenarios.')}</small></div>`
}
