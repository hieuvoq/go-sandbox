import { setupFigures } from './learning'
import './interview.css'
import { dailyPanel, displayDate, planBadge } from './daily'

export function interview(data, { $, api, dialog, esc, icon, paragraphs, refresh, onRate, back, drafts = new Map(), extra = () => '' }) {
  const { Weeks, Rubric } = data.course
  let plan = data.schedule
  let scores = new Map(Object.entries(data.ratings || {}))
  const cards = Weeks.flatMap((w, week) => (w.Questions || []).map((q) => ({ ...q, week })))
  const rated = (q) => scores.has(q.ID)
  const weak = (q) => rated(q) && scores.get(q.ID) < 3
  const summary = (list) => `${list.filter(rated).length} / ${list.length}`
  const filters = [
    ['All questions', () => true],
    ['Unrated', (q) => !rated(q)],
    ['Needs work', weak],
    ['★ Priority', (q) => q.Priority],
  ]
  const todayMode = filters.length
  filters.push(['Today', (q) => plan.Queue.includes(q.ID)])
  filters.push(['Due now', (q) => plan.Due[q.ID] <= plan.Today])
  let refreshOpen
  function showDaily() {
    planBadge(plan)
    dailyPanel(plan, cards, (today, id) => open(-1, today ? todayMode : 0, id))
  }

  function update(data) {
    plan = data.schedule
    scores = new Map(Object.entries(data.ratings))
    showDaily()
    onRate()
    refreshOpen?.()
  }

  let busy = false

  function open(week = -1, initialMode = 0, initialID) {
    dialog(
      'Interview practice',
      `
      <div class="deckTools">
        <button id="toRoad">${icon('chevron-left')} Roadmap</button>
        <select aria-label="Select week" id="deckWeek"><option value="-1">All weeks</option>
          ${Weeks.map(
            (w, i) =>
              `<option value="${i}">Week ${String(i + 1).padStart(2, '0')} · ${esc(
                w.Title
              )}</option>`
          ).join('')}
        </select>
        <select id="deckFilter" aria-label="Filter questions"></select>
      </div>
      <section id="deckStats"></section>
      <div id="deckNotice" role="status"></div>
      <div id="cardArea"></div>`,
      'interview'
    )
    $('toRoad').onclick = back
    const select = $('deckWeek'),
      filter = $('deckFilter'),
      area = $('cardArea')
    select.value = week
    let reading = initialMode !== todayMode
    let active,
      matches,
      revealed = false

    function render(id, mode = +filter.value) {
      const scope = cards.filter((q) => +select.value === -1 || q.week === +select.value)
      const done = scope.filter(rated)
      const mean = done.length
        ? (done.reduce((sum, q) => sum + scores.get(q.ID), 0) / done.length).toFixed(1)
        : '–'
      $('deckStats').innerHTML = `<div><b>${summary(scope)}</b> rated</div>
        <div class="track"><div style="width:${
          (100 * done.length) / (scope.length || 1)
        }%"></div></div>
        <div>Average <b>${mean} / 5</b></div><span>${scope.filter(weak).length} need work</span>`
      const daily = mode === todayMode || mode === todayMode + 1
      filter.innerHTML = filters
        .map(
          ([title, fn], i) => `<option value="${i}">${title} (${scope.filter(fn).length})</option>`
        )
        .join('')
      filter.value = mode
      matches = scope.filter(filters[mode][1])
      if (daily) {
        const position = new Map(plan.Queue.map((id, i) => [id, i]))
        matches.sort((a, b) => position.get(a.ID) - position.get(b.ID))
      }
      const q =
        matches.find((q) => q.ID === id) || (!daily && matches.find((q) => !rated(q))) || matches[0]
      if (active !== q) {
        reading = !daily
        revealed = false
        $('body').scrollTop = 0
      }
      active = q
      if (!q) {
        const next = scope
          .map((q) => plan.Due[q.ID])
          .filter((d) => d > plan.Today)
          .sort()[0]
        const message = daily
          ? 'No more questions due in this selection.' +
            (next ? ' Next review · ' + displayDate(next) : '')
          : 'No questions match this filter.'
        area.innerHTML = `<p>${message}</p><button id="resetDeck">Show all questions</button>`
        $('resetDeck').onclick = () => {
          filter.value = 0
          render()
        }
        return
      }
      const index = matches.indexOf(q)
      const score = scores.get(q.ID)
      const due = plan.Due[q.ID]
      const timing = !due
        ? 'New'
        : due === plan.Today
        ? 'Due today'
        : due < plan.Today
        ? 'Overdue · ' + displayDate(due)
        : 'Next · ' + displayDate(due)
      const labels = [q.Category, q.Level].filter(Boolean).map(esc).join(' · ')
      area.innerHTML = `
        <div class="deckNav">
          <button id="cardPrev" aria-label="Previous question" ${!index ? 'disabled' : ''}>${icon(
        'chevron-left'
      )}</button>
          <select id="cardIndex" aria-label="Jump to question">
            ${matches
              .map(
                (item, i) =>
                  `<option value="${i}">${i + 1}. ${item.Priority ? '★ ' : ''}${esc(item.ID)} ${
                    rated(item) ? '(' + scores.get(item.ID) + '/5)' : ''
                  } · ${esc(item.Prompt)}</option>`
              )
              .join('')}
          </select>
          <small>${index + 1} / ${matches.length}</small>
          <button id="cardNext" aria-label="Next question" ${
            index === matches.length - 1 ? 'disabled' : ''
          }>${icon('chevron-right')}</button>
        </div>
        <section class="flash">
          <div class="cardMeta"><b>W${String(q.week + 1).padStart(2, '0')} · ${esc(q.ID)}</b>
            ${q.Priority ? '<span>★ Priority</span>' : ''}${labels}
            <time class="${due && due <= plan.Today ? 'due' : ''}">${timing}</time>
            <strong>${rated(q) ? score + ' / 5' : 'Unrated'}</strong>
          </div>
          <h3>${esc(q.Prompt)}</h3>
          <div class="studySwitch"><button id="readCard" aria-pressed="${reading}">Learn</button><button id="recallCard" aria-pressed="${!reading}">Practice recall</button></div>
          <div id="studyCard" ${reading?'':'hidden'}>${extra(q.ID)}${paragraphs(q.Detail || q.Answer)}
          <button class="startLab" id="toRecall">Practice recall →</button></div>
          <div id="recallPane" ${reading?'hidden':''}>
          <textarea id="scratch" rows="3" aria-label="Practice answer" spellcheck="false" autocomplete="off"
            placeholder="Answer aloud or jot down a reply here. Notes clear on reload."></textarea>
          <button id="flip" aria-expanded="${revealed}">${
        revealed ? 'Hide answer' : 'Show answer'
      } ${icon(revealed ? 'chevron-down' : 'arrow-right')}</button>
          <div id="reference" ${revealed ? '' : 'hidden'}>
            <div class="shortAnswer">${paragraphs(q.Answer)}</div>
            ${
              q.Detail
                ? `<details><summary>Full reading</summary>${paragraphs(q.Detail)}</details>`
                : ''
            }
            <h4>Rate your answer</h4>
            <div class="scale">${Array.from(
              { length: 6 },
              (_, i) =>
                `<button data-rate="${i}" aria-pressed="${i === score}"><b>${i}</b>${esc(
                  Rubric?.[i] || ''
                )}</button>`
            ).join('')}
            </div>
            ${
              index + 1 < matches.length
                ? `<button id="advance">Next question ${icon('arrow-right')}</button>`
                : ''
            }
          </div>
          </div>
        </section>`
      setupFigures(area)
      function setReading(next) {
        reading = next
        $('studyCard').hidden = !reading
        $('recallPane').hidden = reading
        $('readCard').setAttribute('aria-pressed', String(reading))
        $('recallCard').setAttribute('aria-pressed', String(!reading))
        $('body').scrollTop = 0
        if (!reading) $('scratch').focus()
      }
      $('readCard').onclick = () => setReading(true)
      $('toRecall').onclick = $('recallCard').onclick = () => setReading(false)
      $('cardIndex').value = index
      $('scratch').value = drafts.get(q.ID) || ''
      $('scratch').oninput = (e) => drafts.set(q.ID, e.target.value)
      $('cardPrev').onclick = () => move(index - 1)
      if ($('advance')) $('advance').onclick = () => move(index + 1)
      $('cardNext').onclick = () => move(index + 1)
      $('cardIndex').onchange = (e) => move(+e.target.value)
      $('flip').onclick = () => {
        revealed = !revealed
        render(q.ID)
        $('flip').focus({ preventScroll: true })
        if (revealed) $('flip').scrollIntoView({ block: 'start' })
      }
      area.querySelectorAll('[data-rate]').forEach((btn) => {
        btn.onclick = () => rate(q, +btn.dataset.rate)
      })
      refresh()
    }

    function move(index) {
      $('deckNotice').textContent = ''
      render(matches[index]?.ID)
      $('body').scrollTop = 0
    }

    async function rate(q, score) {
      if (busy) return
      busy = true
      const notice = $('deckNotice')
      notice.textContent = 'Saving…'
      area.querySelectorAll('[data-rate]').forEach((btn) => {
        btn.disabled = true
      })
      try {
        const result = await api('course/ratings?schedule=1', { ID: q.ID, Score: score })
        notice.textContent = `${q.ID} · ${score} / 5 saved · Next review ${displayDate(
          result.schedule.Due[q.ID]
        )}`
        update(result)
      } catch (err) {
        notice.textContent = err.message
      } finally {
        busy = false
        if (area.isConnected)
          area.querySelectorAll('[data-rate]').forEach((btn) => {
            btn.disabled = false
          })
      }
    }

    select.onchange = filter.onchange = () => {
      $('deckNotice').textContent = ''
      revealed = false
      render()
    }
    refreshOpen = () => {
      if (area.isConnected && $('modal').open) render(active?.ID)
    }
    render(initialID, initialMode)
  }

  return { open, summary, cards, showDaily, update }
}
