import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import 'monaco-editor/esm/vs/basic-languages/go/go.contribution'
import 'monaco-editor/esm/vs/editor/contrib/find/browser/findController'
import 'monaco-editor/esm/vs/editor/contrib/comment/browser/comment'
import 'monaco-editor/esm/vs/editor/contrib/bracketMatching/browser/bracketMatching'
import {
  createIcons,
  BookOpen,
  Map as MapIcon,
  LockKeyhole,
  SquareTerminal,
  Settings2,
  List,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  History,
  FlaskConical,
  Braces,
  RotateCcw,
  Maximize2,
  Minimize2,
  Terminal,
  X,
  Play,
  Square,
  Clock3,
  ArrowRight,
  Lightbulb,
  CircleCheck,
  CircleX,
  CloudCheck,
  ListChecks,
  Circle,
} from 'lucide'
import './app.css'
import './learning.css'
import './study.css'
import { renderGuide, diagram, sources, setupFigures } from './learning'
import { planBadge, watchDay } from './daily'
import { interview } from './interview'

const $ = (id) => document.getElementById(id)
const icons = {
  Map: MapIcon,
  LockKeyhole,
  BookOpen,
  SquareTerminal,
  Settings2,
  List,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  History,
  FlaskConical,
  Braces,
  RotateCcw,
  Maximize2,
  Minimize2,
  Terminal,
  X,
  Play,
  Square,
  Clock3,
  ArrowRight,
  Lightbulb,
  CircleCheck,
  CircleX,
  CloudCheck,
  ListChecks,
  Circle,
}
const refresh = () => createIcons({ icons })
const icon = (name) => `<i data-lucide="${name}"></i>`
const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const number = (i) => String(i + 1).padStart(2, '0')
const status = (id, on) => {
  $(id).classList.toggle('active', on)
  $(id).setAttribute('aria-pressed', String(on))
}
let noticeTimer
function notice(s) {
  $('notice').textContent = s
  $('notice').hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => ($('notice').hidden = true), 4700)
}

async function api(path, data, options = {}) {
  const init =
    data === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
  const res = await fetch('/api/' + path, {
    ...init,
    ...options,
    headers: { ...init.headers, 'X-Local-Sandbox': '1' },
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

self.MonacoEnvironment = { getWorker: () => new Worker('/worker.js', { type: 'module' }) }
monaco.editor.defineTheme('graphite', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'keyword', foreground: 'C39AFB' },
    { token: 'comment', foreground: '829285', fontStyle: 'italic' },
    { token: 'string', foreground: 'A9D69F' },
    { token: 'number', foreground: 'F2B383' },
    { token: 'type', foreground: '63DCCA' },
    { token: 'identifier', foreground: 'CEE1F7' },
    { token: 'delimiter', foreground: 'B0BCCC' },
  ],
  colors: {
    'editor.background': '#111419',
    'editor.lineHighlightBackground': '#191e26',
    'editorLineNumber.foreground': '#667080',
    'editorLineNumber.activeForeground': '#c3cedf',
    'editorCursor.foreground': '#58dfb2',
    'editorIndentGuide.background1': '#282d36',
    'editor.selectionBackground': '#304558',
    'editor.lineHighlightBorder': '#00000000',
  },
})
const settings = {
  fontSize: 14,
  wordWrap: 'on',
  ...JSON.parse(localStorage.getItem('go.preferences') || '{}'),
}
const editor = monaco.editor.create($('editor'), {
  model: null,
  theme: 'graphite',
  automaticLayout: true,
  fontFamily: 'Jet, monospace',
  fontLigatures: false,
  ...settings,
  lineHeight: 23,
  padding: { top: 16, bottom: 12 },
  lineNumbersMinChars: 3,
  scrollBeyondLastLine: false,
  minimap: { enabled: false },
  folding: false,
  glyphMargin: false,
  renderLineHighlight: 'all',
  overviewRulerLanes: 0,
  scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
  stickyScroll: { enabled: false },
  contextmenu: false,
  ariaLabel: 'Go code editor',
})
function theme(mode) {
  document.documentElement.dataset.theme = mode
  monaco.editor.setTheme(mode === 'light' ? 'vs' : 'graphite')
  $('theme').textContent = mode === 'light' ? '☾' : '☀'
  $('theme').title = mode === 'light' ? 'Switch to dark mode' : 'Switch to light mode'
  $('theme').setAttribute('aria-label', $('theme').title)
}
theme(localStorage.getItem('go.theme') === 'light' ? 'light' : 'dark')
$('theme').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
  theme(next)
  localStorage.setItem('go.theme', next)
}

document.fonts.load('14px Jet').then(() => monaco.editor.remeasureFonts())
let lessons,
  progress,
  lesson,
  index,
  model,
  tests,
  view,
  tab,
  selected,
  latest,
  controller,
  dirty = false,
  revision = 0
const isPlay = () => lesson.ID === 'play'
const locked = () => editor.getModel() === tests
const draft = () => ({ Code: model.getValue(), Stdin: isPlay() ? $('stdin').value : '' })
const current = () =>
  latest &&
  latest.Draft.Code === model.getValue() &&
  (!isPlay() || latest.Draft.Stdin === $('stdin').value)
let practice, roadmap, deck
const privateWeek = () => Boolean(lesson?.Stage)

const pct = () => lessons.filter((l) => l.ID !== 'play' && progress[l.ID].Solved).length
const count = () => practice.length - 1
let timer,
  queue = Promise.resolve()
function modified() {
  revision++
  dirty = true
  $('save').textContent = 'Saving…'
  clearTimeout(timer)
  timer = setTimeout(save, 450)
  if (latest && !controller) renderTests()
}
const savedLabel = location.hostname.endsWith('.vercel.app') ? 'Saved on Vercel' : 'Saved locally'

async function save() {
  clearTimeout(timer)
  if (!dirty) return true
  const rev = revision,
    id = lesson.ID,
    d = draft()
  const task = queue.then(() => api(id + '/save', d))
  queue = task.catch(() => {})
  try {
    await task
    progress[id].Draft = d
    if (lesson.ID === id && rev === revision) {
      dirty = false
      $('save').innerHTML = icon('cloud-check') + savedLabel
      refresh()
    }
    return true
  } catch (e) {
    $('save').textContent = 'Save failed'
    notice(e.message)
    return false
  }
}
window.addEventListener('pagehide', () => {
  if (dirty) {
    clearTimeout(timer)
    api(lesson.ID + '/save', draft(), { keepalive: true }).catch(() => {})
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && dirty) save()
})
function dialog(title, html, kind = '') {
  $('modal').className = kind
  $('body').scrollTop = 0
  $('dialogtitle').textContent = title
  $('body').innerHTML = html
  setupFigures($('body'))
  $('modal').showModal()
  refresh()
}
function confirmChange(title, text, action, fn) {
  dialog(title, `<p>${text}</p><button id="confirm" class="primary">${action}</button>`)
  $('confirm').onclick = () => {
    $('modal').close()
    fn()
  }
}
function library() {
  if (privateWeek()) return roadmapPicker()
  return practicePicker()
}
function practicePicker() {
  dialog(
    'Practice library',
    practice
      .slice(0, -1)
      .map(
        (l, i) => `<button class="choice ${l.ID === lesson.ID ? 'selected' : ''}" data-index="${i}">
 <span class="num">${number(i)}</span><span>${l.Title}<small>${l.Topic} · ${l.Level} · ${
          l.Duration
        }</small></span>
 <div class="spacer"></div>${
   progress[l.ID].Solved ? '<span class="ok">' + icon('circle-check') + '</span>' : icon('circle')
 }</button>`
      )
      .join('')
  )
  document.querySelectorAll('.choice').forEach(
    (el) =>
      (el.onclick = () => {
        $('modal').close()
        openLesson(+el.dataset.index, practice)
      })
  )
}
let guide, hasPDF
const editions = {}
function useEdition(lang) {
  const book = editions[lang] || editions.vi
  guide = book?.guide
  hasPDF = book?.hasPDF
}
const weekKey = w => w.ID.split('.').pop()
const noteFor = w => w?.Stage ? guide?.Notes?.[weekKey(w)] : undefined
const complete = w => progress[w.ID].Reviewed && (noteFor(w)?.optional || progress[w.ID].Solved)
let language = 'vi'
const interviewDrafts = new Map()

function languageButton(button) {
  button.innerHTML = language === 'vi' ? '<b>VI</b> / EN' : 'VI / <b>EN</b>'
  button.title = language === 'vi' ? 'Switch Roadmap to English' : 'Chuyển lộ trình sang tiếng Việt'
  button.setAttribute('aria-label', button.title)
}

async function switchLanguage(inPicker = false) {
  const button = $('language')
  if (button.disabled || opening) return
  button.disabled = true
  const picker = $('roadLanguage')
  if (picker) picker.disabled = true
  try {
    const next = language === 'vi' ? 'en' : 'vi'
    await loadRoadmap(next)
    language = next
    useEdition(next)
    languageButton(button)
    localStorage.setItem('go.course.language', language)
    // Preserve the editor model, undo history and test results.
    if (privateWeek()) {
      lessons = roadmap.Weeks
      lesson = lessons[index]
      if (view !== 'history') await show(view)
      renderTests()
    }
    if (inPicker && picker?.isConnected && $('modal').open) await roadmapPicker()
    return true
  } catch (e) {
    notice(e.message)
  } finally {
    button.disabled = false
    if (picker) picker.disabled = false
  }
}

async function loadRoadmap(lang = language) {
  if (roadmap && lang === language) return
  const data = await api('course?lang=' + lang)
  if (!roadmap) Object.assign(progress, data.progress)
  roadmap = data.course
  deck = interview(data, {
    $,
    api,
    dialog,
    esc,
    icon,
    paragraphs,
    refresh,
    back: roadmapPicker,
    drafts: interviewDrafts,
    extra: id => diagram(guide, id, lang) + sources(guide, id),
    onRate: () => {
      if ($('weekStats')) $('weekStats').textContent = deck.summary(lesson.Questions)
    },
  })
}

async function roadmapPicker() {
  await loadRoadmap()
  const all = roadmap.Weeks
  const next = all.findIndex((w) => !complete(w))
  const last = all.findIndex((w) => w.ID === localStorage.getItem('go.week'))
  const resume =
    last >= 0 && !complete(all[last])
      ? last
      : Math.max(0, next)
  const stages = new Map()
  const solved = all.filter((w) => progress[w.ID].Solved).length
  const reviewed = all.filter((w) => progress[w.ID].Reviewed).length
  all.forEach((w, i) => {
    if (!stages.has(w.Stage)) stages.set(w.Stage, [])
    stages.get(w.Stage).push(i)
  })
  const sections = [...stages.entries()]
    .map(
      ([stage, rows], j) => `<section class="phase">
 <h3><b>${number(j)}</b>${esc(stage)}</h3>
 ${rows
   .map((i) => {
     const l = all[i],
       p = progress[l.ID]
     const cleared = complete(l)
     const info = cleared ? 'Completed' : p.Solved ? 'Solved' : p.Reviewed ? 'Reviewed' : p.Attempts || p.Draft ? 'In progress' : 'Not started'
     return `<button class="weekChoice ${l.ID === lesson.ID ? 'selected' : ''}" data-week="${i}">
     <span class="num">${number(i)}</span><span>${esc(l.Title)}</span>
     ${l.Questions?.length ? `<small class="weekStats">${deck.summary(l.Questions)}</small>` : ''}
     <span class="flag ${
       cleared ? 'ok' : p.Solved || p.Reviewed || p.Attempts || p.Draft ? 'pending' : ''
}" aria-label="${info}" title="${info}">${icon(
       cleared ? 'circle-check' : p.Solved || p.Reviewed || p.Attempts || p.Draft ? 'clock-3' : 'circle'
     )}</span>
   </button>`
   })
   .join('')}</section>`
    )
    .join('')
  dialog(
    roadmap.Title,
    `<div class="roadhead">
 ${ $('language').hidden ? '' : '<button id="roadLanguage"></button>' }
 <span class="line">${icon('lock-keyhole')}Private · Local only</span>
 <span>${all.filter(complete).length} / ${all.length} complete · ${reviewed} reviewed · ${solved} labs solved</span>
 ${
   deck.cards.length
     ? `<button id="allCards">${icon('list-checks')} Interview · ${deck.summary(
         deck.cards
       )}</button>`
     : ''
 }
 <button data-week="${resume}" class="goWeek">${next < 0 ? 'Review' : 'Continue'} · ${number(
      resume
    )}${icon('arrow-right')}</button>
 </div><div class="track"><div style="width:${
   (100 * solved) / all.length
 }%"></div></div>
 ${deck.cards.length ? '<section id="dailyPanel"></section>' : ''}
 <div class="stages">${sections}</div>`,
    'road'
  )
  deck.showDaily()
  if ($('allCards')) $('allCards').onclick = () => deck.open()
  $('body')
    .querySelectorAll('[data-week]')
    .forEach(
      (el) =>
        (el.onclick = () => {
          $('modal').close()
          openLesson(+el.dataset.week, all)
        })
    )
  if ($('roadLanguage')) {
    languageButton($('roadLanguage'))
    $('roadLanguage').onclick = () => switchLanguage(true)
  }
}

function paragraphs(s) {
  // Fenced code keeps its blank lines and indentation; other text splits on blank lines.
  return esc(s)
    .split(/^```[^\n]*\n([\s\S]*?)^```$/m)
    .map((part, i) =>
      i % 2
        ? '<pre>' + part.replace(/\n$/, '') + '</pre>'
        : part
            .split(/\n\n+/)
            .filter((t) => t.trim())
            .map((t) =>
              /^#{1,5} /.test(t)
                ? '<h3>' + t.replace(/^#+ /, '') + '</h3>'
                : t.split('\n').every((l) => l.startsWith('|'))
                  ? table(t)
                  : '<p>' + t + '</p>'
            )
            .join('')
    )
    .join('')
}
// A Markdown pipe table: first row is the header, the |---| row is dropped.
function table(t) {
  const rows = t
    .split('\n')
    .filter((l) => !/^\|[\s:|-]+\|?$/.test(l))
    .map((l) => l.replace(/^\||\|$/g, '').split('|'))
  const cells = (r, tag) => r.map((c) => `<${tag}>${c.trim()}</${tag}>`).join('')
  return `<table class="md"><tr>${cells(rows[0], 'th')}</tr>${rows
    .slice(1)
    .map((r) => `<tr>${cells(r, 'td')}</tr>`)
    .join('')}</table>`
}
function showWeek(l, name, area) {
  const p = progress[l.ID],
    c = l.Cases[0]
  const title = `<div class="stageName">${esc(l.Stage)}</div><h1>${esc(l.Title)}</h1>
 <div class="meta"><span class="tag easy">${esc(l.Level)}</span>${noteFor(l)?.separate && name === 'learn' ? '' : `<span class="tag">${esc(l.Topic)}</span>`}
 <span class="line">${icon('clock-3')}${esc(l.Duration)}</span>${
    p.Solved ? '<span class="ok">✓ Solved</span>' : ''
  }</div>`
  if (name === 'problem') {
    area.innerHTML =
      title +
      `${noteFor(l) ? `<p class="labLink">${esc(noteFor(l)[language][2])}</p>` : ''}<h3>Exercise</h3><p>${esc(l.Task)}</p>
    <div class="sample"><small>${esc(c.Name)}</small><pre>${esc(c.Input)}</pre><code>→ ${esc(
        c.Want
      )}</code></div>
    <details><summary>${icon('lightbulb')}Hint</summary><p>${esc(l.Hint)}</p></details>
    <button id="openStudy">Back to Learn ${icon('arrow-right')}</button>`
    $('openStudy').onclick = () => show('learn')
    return
  }
  const note = noteFor(l)
  const [heading, lead, bridge] = note?.[language] || []
  const vi = language === 'vi'
  const key = weekKey(l)
  const figure = guide?.Figures?.[key] ? key : note?.topic
  const related = guide?.Chapters?.find(ch => ch.ID === note?.topic)
  const reading = l.Readings.map((r,i) => `<button class="reading" data-read="${i}">${icon('book-open')}<span>${esc(r.Title)}</span>${icon('chevron-right')}</button>`).join('')
  area.innerHTML = title + `
    ${lead ? `<h2>${esc(heading)}</h2><p class="lead">${esc(lead)}</p>` : ''}
    ${diagram(guide,figure,language)}
    ${note?.separate ? '' : `<h3>${vi?'Cơ chế':'How it works'}</h3>${paragraphs(l.Theory)}`}
    ${note?.question ? sources(guide,note.question) : ''}
    ${related ? `<button class="deepDive" id="relatedTopic">${vi?'Đọc chuyên đề':'Read lesson'} · ${esc(related.Title)} ↗</button>` : ''}
    <h3>${vi?'Bài đọc':'Readings'}</h3>${reading}
    <details class="weekPlan"><summary>${vi?'Kế hoạch tuần':'Weekly plan'}</summary>${paragraphs(l.Plan)}</details>
    <div id="discuss"><h3>${vi?'Tự giải thích':'Check your understanding'}</h3>
    ${note?.separate ? '' : `<p>${esc(l.Interview)}</p>`}</div>
    <h3>${vi?'Tự đánh giá':'Self-review'}</h3>${paragraphs(l.Review)}
    <label class="review"><input id="review" type="checkbox" ${p.Reviewed?'checked':''}> ${vi?'Đã hoàn thành tự đánh giá':'I completed the weekly review'}</label>
    ${note?.optional ? `<details class="weekPlan"><summary>${vi?'Bài code riêng · không bắt buộc':'Separate optional coding lab'}</summary>${note.separate ? paragraphs(l.Theory) + '<p>' + esc(l.Interview) + '</p>' : ''}` : ''}
    <section class="applyCard"><h3>${vi?'Vận dụng':'Apply the concept'} · ${esc(l.Topic)}</h3>
    ${bridge ? `<p>${esc(bridge)}</p>` : ''}
    <button class="startLab" id="applyLesson">${vi?'Mở bài thực hành':'Open exercise'} ${icon('arrow-right')}</button></section>
    ${note?.optional ? '</details>' : ''}`
  $('applyLesson').onclick = () => show('problem')
  if ($('relatedTopic')) {
    const direct = note.question
    if (direct) {
      const prompt = deck.cards.find(q => q.ID === direct)?.Prompt
      if (prompt) $('relatedTopic').textContent = (vi ? 'Đọc thêm' : 'Related question') + ' · ' + direct + ' · ' + prompt
    }
    $('relatedTopic').onclick = () => openGuide(direct || note.topic)
  }
  area.querySelectorAll('[data-read]').forEach(
    (btn) =>
      (btn.onclick = () => {
        const item = l.Readings[+btn.dataset.read]
        const id = item.Title.split(' ')[0]
        dialog(item.Title, diagram(guide, id, language) + paragraphs(item.Text) + sources(guide, id), 'reader')
      })
  )
  $('review').onchange = async (e) => {
    const field = e.target
    field.disabled = true
    try {
      p.Reviewed = await api(l.ID + '/review', { Done: field.checked })
      if (lesson === l) course()
    } catch (err) {
      field.checked = p.Reviewed
      notice(err.message)
    } finally {
      field.disabled = false
    }
  }
}

function course() {
  if (privateWeek()) {
    const all = lessons.length
    const reviewed = lessons.filter((l) => progress[l.ID].Reviewed).length
    $('position').textContent = number(index) + ' / ' + all
    $('prev').disabled = index === 0
    $('next').disabled = index === all - 1
    $('history').innerHTML =
      icon('history') +
      'History' +
      (progress[lesson.ID].Attempts ? ' · ' + progress[lesson.ID].Attempts : '')
    $(
      'course'
    ).innerHTML = `<button id="overall">${lessons.filter(complete).length} / ${all} complete <span class="spacer"></span>${reviewed} reviewed ${icon(
      'chevron-right'
    )}</button><div class="track"><div style="width:${(100 * lessons.filter(complete).length) / all}%"></div></div>`
    $('overall').onclick = roadmapPicker
    refresh()
    return
  }
  const p = progress[lesson.ID]
  $('course').innerHTML = isPlay()
    ? `<small>Go 1.25 · Standard library · 18s limit</small>`
    : `<button id="overall">Course progress <span class="spacer"></span>${pct()} / ${count()} solved ${icon(
        'chevron-right'
      )}</button><div class="track"><div style="width:${(100 * pct()) / count()}%"></div></div>`
  if (!isPlay()) $('overall').onclick = library
  $('position').textContent = number(index) + ' / ' + number(count() - 1)
  $('prev').disabled = index === 0
  $('next').disabled = index >= count() - 1
  $('history').innerHTML = icon('history') + 'History' + (p.Attempts ? ' · ' + p.Attempts : '')
  refresh()
}
function renderProblem() {
  const l = lesson,
    c = l.Cases[0]
  const visual =
    l.ID === 'cursor'
      ? `<h3>Example</h3><p>Page one ends at <code>100:3</code>. The next page starts at the next log in that same block.</p>
 <div class="sample"><small>Event stream</small><div class="flow"><span>100:3</span>${icon(
   'arrow-right'
 )}<span class="win">100:7</span><span class="win">102:0</span></div>
 <small>Highlighted events belong on page two.</small></div>`
      : `<h3>Example</h3><div class="sample"><pre>${esc(c.Input)}</pre><code>→ ${esc(
          c.Want
        )}</code></div>`
  return `<h1>${l.Title}</h1><div class="meta"><span class="tag ${l.Level.toLowerCase()}">${
    l.Level
  }</span><span class="tag">${l.Topic}</span><span class="line">${icon('clock-3')}${l.Duration}</span>${
    progress[l.ID].Solved ? '<span class="ok">✓ Solved</span>' : ''
  }</div>
 <h3>Your task</h3><p>${l.Task.replace(/(\w+\([^)]*\)|true|false|nil)/g, '<code>$1</code>')}</p>
 ${visual}<details><summary>${icon('lightbulb')}Show hint</summary><p>${l.Hint}</p></details>`
}
async function show(name) {
  const read = name !== 'problem' && !isPlay()
  document.querySelector('main').classList.toggle('readingMode', read)
  $('work').hidden = read
  if (!read) requestAnimationFrame(() => editor.layout())
  $('problem').innerHTML = icon('file-text') + (isPlay() ? 'Guide' : noteFor(lesson)?.optional ? 'Optional lab' : 'Problem')
  view = name
  for (const key of ['problem', 'learn', 'history']) status(key, key === name)
  const area = $('content'),
    l = lesson
  area.scrollTop = 0
  if (privateWeek() && name !== 'history') {
    showWeek(l, name, area)
    setupFigures(area)
    if (name === 'learn' && l.Questions?.length) {
      area.querySelector('#discuss').insertAdjacentHTML(
        'beforeend',
        `<button id="weekCards">${icon('list-checks')} ${language === 'vi' ? 'Học và tự ôn' : 'Study questions'} · ${l.Questions.length}
          <span id="weekStats">${deck.summary(l.Questions)}</span>${icon('chevron-right')}</button>`
      )
      $('weekCards').onclick = () => deck.open(index)
    }
    refresh()
    return
  }
  if (name === 'problem') {
    area.innerHTML = isPlay()
      ? `<h1>Playground</h1><p>Write a complete Go program using <code>package main</code>. Run it with the standard library in a fresh container.</p>
  <h3>Standard input</h3><p>Open the Input tab below the editor to supply text for <code>os.Stdin</code>.</p>
  <h3>Limits</h3><p>2 CPUs · 768 MiB · 18 seconds<br>Network disabled · 96 KiB of output</p>`
      : renderProblem()
  } else if (name === 'learn') {
    area.innerHTML = `<h1>${l.Title}</h1><h3>How it works</h3><p>${l.Theory}</p><h3>Think it through</h3><p>${l.Hint}</p><h3>Interview follow-up</h3><p>${l.Interview}</p><section class="applyCard"><h3>Apply the concept</h3><p>${esc(l.Task)}</p><button class="startLab" id="applyLesson">Open exercise →</button></section>`
    $('applyLesson').onclick = () => show('problem')
  } else {
    area.innerHTML = '<p>Loading runs…</p>'
    try {
      const list = await api(l.ID + '/history')
      if (l !== lesson || view !== 'history') return
      area.innerHTML =
        '<h1>Run history</h1><p>' +
        (list.length
          ? 'Select a recent run to inspect its code and output.'
          : 'Run your code to save your first attempt.') +
        '</p>' +
        list
          .map(
            (a, i) =>
              `<button class="record" data-row="${i}">${icon(
                a.Result.Pass ? 'circle-check' : 'circle-x'
              )}<span>${a.Result.Pass ? 'Passed' : 'Failed'} · ${a.Result.Millis} ms<small>${new Date(
                a.At
              ).toLocaleString()}</small></span><div class="spacer"></div>${icon(
                'chevron-right'
              )}</button>`
          )
          .join('')
      area.querySelectorAll('.record').forEach(
        (el) =>
          (el.onclick = () => {
            const a = list[el.dataset.row]
            dialog(
              'Saved run',
              `<pre>${esc(a.Draft.Code)}</pre>${
                a.Draft.Stdin ? '<h3>Input</h3><pre>' + esc(a.Draft.Stdin) + '</pre>' : ''
              }<h3>Output</h3><pre>${esc(
                a.Result.Output
              )}</pre><button class="primary" id="restore">Restore this draft</button>`
            )
            $('restore').onclick = () => {
              $('modal').close()
              replaceDraft(a.Draft)
              latest = a
              renderTests()
              show('problem')
            }
          })
      )
    } catch (e) {
      notice(e.message)
    }
  }
  refresh()
}

function openFile(readonly) {
  editor.setModel(readonly ? tests : model)
  editor.updateOptions({ readOnly: readonly })
  status('file', !readonly)
  status('tests', readonly)
  $('format').disabled = readonly
  $('reset').disabled = readonly
}
function replaceDraft(d) {
  openFile(false)
  editor.executeEdits('restore', [{ range: model.getFullModelRange(), text: d.Code }])
  editor.pushUndoStop()
  if (isPlay()) $('stdin').value = d.Stdin
  modified()
}
let opening = false
async function openLesson(i, target = lessons) {
  if (opening || i < 0 || i >= target.length) return
  if (controller) {
    notice('Stop the current run before switching lessons.')
    return
  }
  document.querySelector('main').classList.remove('focus')
  $('expand').innerHTML = icon('maximize-2')
  opening = true
  try {
    if (!(await save())) return
    const l = target[i],
      p = progress[l.ID]
    const list = p.Attempts ? await api(l.ID + '/history') : []
    if (dirty && !(await save())) return
    lessons = target
    index = i
    lesson = l
    latest = list[0]
    selected = Math.max(0, latest?.Result.Cases?.indexOf('fail') ?? -1)
    tab = 'cases'
    localStorage.setItem('go.lesson', l.ID)
    if (!isPlay()) localStorage.setItem(privateWeek() ? 'go.week' : 'go.practice', l.ID)
    status('roadmap', privateWeek())
    $('library').innerHTML = privateWeek()
      ? icon('lock-keyhole') + 'Private course' + icon('chevron-down')
      : icon('list') + 'Lessons' + icon('chevron-down')
    document.title = privateWeek() ? 'Roadmap · Go Sandbox' : l.Title + ' · Go Sandbox'
    status('practice', !isPlay() && !privateWeek())
    status('play', isPlay())
    $('lessonbar').hidden = isPlay()
    $('learn').hidden = isPlay()
      $('tests').hidden = isPlay()
    $('file').innerHTML = '<b>GO</b>' + (isPlay() ? 'main.go' : 'solution.go')
    $('cases').innerHTML = isPlay()
      ? icon('terminal') + 'Input'
      : icon('list-checks') + 'Test cases <span>' + l.Cases.length + '</span>'
    $('save').innerHTML = icon('cloud-check') + (p.Draft ? savedLabel : 'Starter code')
    $('details').replaceChildren()
    editor.setModel(null)
    model?.dispose()
    tests?.dispose()
    model = monaco.editor.createModel(p.Draft?.Code ?? l.Starter, 'go')
    model.updateOptions({ tabSize: 4 })
    tests = monaco.editor.createModel(l.Tests, 'go')
    model.onDidChangeContent(modified)
    openFile(false)
    if (isPlay()) {
      const field = document.createElement('textarea')
      field.id = 'stdin'
      field.placeholder = 'Optional standard input'
      field.setAttribute('aria-label', 'Standard input')
      field.value = p.Draft?.Stdin ?? ''
      field.oninput = modified
      $('details').append(field)
    }
    $('work').classList.remove('collapsed')
    if (current() && (isPlay() || !latest.Result.Cases?.some(Boolean))) tab = 'output'
    course()
    show(isPlay() ? 'problem' : 'learn')
    renderTests()
    runLabel()
  } catch (e) {
    notice(e.message)
  } finally {
    opening = false
  }
}

function renderTests() {
  const r = current() ? latest.Result : null
  const cases = lesson.Cases || [],
    states = r?.Cases || []
  const n = states.filter((s) => s === 'pass').length
  const box = $('details')
  status('cases', tab === 'cases')
  status('output', tab === 'output')
  $('score').className = r ? (r.Pass ? 'ok' : 'failed') : ''
  $('score').textContent = controller
    ? 'Running…'
    : r
    ? (isPlay() ? (r.Pass ? 'Finished' : 'Failed') : n + '/' + cases.length + ' passed') +
      ' · ' +
      r.Millis +
      ' ms'
    : latest
    ? 'Edited'
    : ''
  if (isPlay()) {
    $('stdin').hidden = tab !== 'cases'
    box.querySelector('pre')?.remove()
  } else box.replaceChildren()
  if (tab === 'output') {
    const pre = document.createElement('pre')
    pre.textContent = controller
      ? 'Running in Docker…'
      : r
      ? r.Output || 'Program exited without output.'
      : 'Run your code to see output.'
    box.append(pre)
  } else if (!isPlay()) {
    const c = cases[selected],
      state = states[selected]
    const failure = r?.Output.split('--- FAIL: TestCase' + (selected + 1) + ' ')[0]
      .split('=== RUN   TestCase' + (selected + 1))
      .pop()
      .trim()
      .replace(/^solution_test.go:\d+: /, '')
    box.innerHTML = `<div class="chips">${cases
      .map(
        (item, i) =>
          `<button data-case="${i}" class="${selected === i ? 'selected ' : ''}${
            states[i] === 'pass' ? 'ok' : states[i] === 'fail' ? 'failed' : ''
          }">${states[i] ? icon(states[i] === 'pass' ? 'circle-check' : 'circle-x') : ''}Case ${
            i + 1
          }</button>`
      )
      .join('')}</div>
  <strong>${esc(c.Name)}</strong><div class="line"><small>Input</small><code>${esc(
      c.Input
    )}</code></div><div class="line"><small>Expected</small><code>${esc(c.Want)}</code></div>
  ${state === 'fail' ? '<pre class="failed">' + esc(failure) + '</pre>' : ''}`
    box.querySelectorAll('button').forEach(
      (el) =>
        (el.onclick = () => {
          selected = +el.dataset.case
          renderTests()
        })
    )
  }
  refresh()
}
function runLabel() {
  $('run').disabled = false
  $('run').classList.toggle('stop', !!controller)
  $('run').innerHTML = controller
    ? icon('square') + 'Stop'
    : icon('play') + (isPlay() ? 'Run code' : 'Run tests')
  refresh()
}
async function run() {
  if (controller) {
    controller.abort()
    return
  }
  if (opening || !lesson) return
  const d = draft()
  controller = new AbortController()
  const signal = controller.signal
  $('work').classList.remove('collapsed')
  tab = 'output'
  runLabel()
  renderTests()
  try {
    if (!(await save()) || signal.aborted) return
    const a = await api(lesson.ID + '/run', d, { signal })
    const p = progress[lesson.ID]
    latest = a
    p.Attempts++
    p.Solved ||= a.Result.Pass
    const fail = a.Result.Cases?.indexOf('fail') ?? -1
    if (!isPlay() && (fail >= 0 || a.Result.Pass)) {
      tab = 'cases'
      selected = Math.max(0, fail)
    }
    if (!current()) notice('Code changed during this run. See History for its result.')
    course()
    if (view === 'history' || (view === 'problem' && a.Result.Pass)) show(view)
  } catch (e) {
    notice(signal.aborted ? 'Execution stopped' : e.message)
    if (!signal.aborted) checkDocker()
  } finally {
    controller = null
    runLabel()
    renderTests()
  }
}
async function checkDocker() {
  const ready = await api('docker').catch(() => false)
  $('docker').classList.toggle('up', ready)
  $('docker').innerHTML = '<span></span>' + (ready ? 'Docker ready' : 'Docker offline')
  return ready
}
$('docker').onclick = async () => {
  const ready = await checkDocker()
  dialog(
    'Docker runner',
    ready
      ? '<p>The local runner image is available. Each run uses a new container with no network access.</p>'
      : '<p>Start Docker, run <code>make image</code> in the project directory, then check again. You can still edit and save drafts.</p>'
  )
}
$('settings').onclick = () => {
  dialog(
    'Editor settings',
    `<label class="option">Font size<select id="size">${[12, 14, 16, 18, 20]
      .map((n) => `<option ${settings.fontSize === n ? 'selected' : ''}>${n}</option>`)
      .join('')}</select></label>
 <label class="option">Wrap long lines<input type="checkbox" id="wrap" ${
   settings.wordWrap === 'on' ? 'checked' : ''
 }></label>`
  )
  $('body').onchange = () => {
    if (!$('size')) return
    settings.fontSize = +$('size').value
    settings.wordWrap = $('wrap').checked ? 'on' : 'off'
    editor.updateOptions(settings)
    localStorage.setItem('go.preferences', JSON.stringify(settings))
  }
}
$('close').onclick = () => $('modal').close()
$('roadmap').onclick = () => roadmapPicker().catch((e) => notice(e.message))
$('practice').onclick = () =>
  isPlay() || privateWeek()
    ? openLesson(
        Math.max(
          0,
          practice.findIndex((l) => l.ID === localStorage.getItem('go.practice'))
        ),
        practice
      )
    : practicePicker()
$('play').onclick = () => {
  if (!isPlay()) openLesson(count(), practice)
}
$('library').onclick = library
$('prev').onclick = () => openLesson(index - 1)
$('next').onclick = () => openLesson(index + 1)
for (const key of ['problem', 'history', 'learn']) $(key).onclick = () => show(key)
$('tests').onclick = () => openFile(true)
$('file').onclick = () => openFile(false)
$('format').onclick = async () => {
  const d = draft(),
    m = model
  try {
    const code = await api(lesson.ID + '/format', d)
    if (m === model && m.getValue() === d.Code && !locked()) {
      editor.executeEdits('format', [{ range: m.getFullModelRange(), text: code }])
      editor.pushUndoStop()
      notice('Formatted with gofmt')
    }
  } catch (e) {
    notice(e.message)
  }
}
$('reset').onclick = () =>
  confirmChange(
    'Reset code?',
    'Replace this draft with the starter code? Your saved runs will stay in History.',
    'Reset code',
    () => replaceDraft({ Code: lesson.Starter, Stdin: '' })
  )
$('expand').onclick = () => {
  const on = document.querySelector('main').classList.toggle('focus')
  $('expand').innerHTML = icon(on ? 'minimize-2' : 'maximize-2')
  refresh()
}
$('collapse').onclick = () => $('work').classList.toggle('collapsed')
for (const key of ['cases', 'output'])
  $(key).onclick = () => {
    tab = key
    $('work').classList.remove('collapsed')
    renderTests()
  }
$('run').onclick = run
document.querySelector('.shortcut').textContent = navigator.platform.includes('Mac')
  ? '⌘ Enter'
  : 'Ctrl Enter'
editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, run)
editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => save())
let readingWrites = Promise.resolve()
function saveReading(state) {
  readingWrites = readingWrites.then(() => api('course/reading', state))
    .catch(e => notice(e.message))
}

async function openGuide(initial = '') {
  try {
    await loadRoadmap()
    dialog('Learning', '<div id="studyRoot"></div>', 'studyDialog')
    const canSwitch = Boolean(editions.en)
    const switchBook = async next => {
      if (!await switchLanguage() || next !== language) return
      return {guide, cards:deck.cards, download:hasPDF ? downloadGuide : null}
    }
    renderGuide($('studyRoot'), guide, deck.cards, hasPDF ? downloadGuide : null,
      canSwitch ? language : 'vi', initial, canSwitch ? switchBook : null, null, saveReading)
  } catch (e) { notice(e.message) }
}

async function downloadGuide() {
  const lang = editions.en ? language : 'vi'
  const res = await fetch('/api/learning/pdf?lang=' + lang, { headers: { 'X-Local-Sandbox': '1' } })
  if (!res.ok) throw new Error('PDF unavailable')
  const url = URL.createObjectURL(await res.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = lang === 'en' ? 'learning.en.pdf' : 'learning.pdf'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

async function init() {
  refresh()
  checkDocker()
  const data = await api('state')
  practice = lessons = data.lessons
  progress = data.progress
  $('roadmap').hidden = !data.hasCourse
  if (data.hasLearning) {
    try {
      editions.vi = await api('learning')
      if (editions.vi.hasEnglish && data.hasEnglish) editions.en = await api('learning?lang=en')
      const reading = await api('course/reading')
      if (reading) {
        const key = 'go.guide.' + editions.vi.guide.Slug
        localStorage.setItem(key + '.last', JSON.stringify(reading.Last))
        localStorage.setItem(key + '.done', JSON.stringify(reading.Done || []))
      }
    } catch (e) { notice(e.message) }
  }
  useEdition(data.hasEnglish && localStorage.getItem('go.course.language') === 'en' ? 'en' : 'vi')
  $('learning').hidden = !guide
  $('learning').onclick = () => openGuide()
  $('language').hidden = !data.hasEnglish
  if (data.hasEnglish) {
    if (localStorage.getItem('go.course.language') === 'en') language = 'en'
    languageButton($('language'))
    $('language').onclick = () => switchLanguage()
  }
  document.body.classList.toggle('hasCourse', data.hasCourse)
  if (data.hasCourse) {
    watchDay(api, (plan) => {
      if (deck) deck.update(plan)
      else planBadge(plan.schedule)
    }, notice)
  }
  const last = localStorage.getItem('go.lesson') || (data.hasCourse ? 'course.first' : '')
  if (data.hasCourse && last.startsWith('course.')) {
    try {
      await loadRoadmap()
      const i = roadmap.Weeks.findIndex((l) => l.ID === last)
      if (i >= 0 || last === 'course.first') return openLesson(Math.max(0, i), roadmap.Weeks)
    } catch (e) {
      notice(e.message)
    }
  }
  await openLesson(
    Math.max(
      0,
      practice.findIndex((l) => l.ID === last)
    )
  )
}
init().then(() => {
  const query = new URLSearchParams(location.search)
  if (guide && query.has('learning')) return openGuide(query.get('learning'))
}).catch((e) => notice(e.message))
