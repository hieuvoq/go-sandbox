import './daily.css'

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short' })
const localDate = (value) => new Date(value + 'T12:00:00')
export const displayDate = (value) => shortDate.format(localDate(value))

export function planBadge(plan) {
  const button = document.getElementById('roadmap')
  const count = plan.Queue.length
  button.title = count ? `${count} questions in today's plan` : 'Local course'
  if (count) button.dataset.today = count
  else delete button.dataset.today
}

export function dailyPanel(plan, cards, openCard) {
  const panel = document.getElementById('dailyPanel')
  if (!panel) return
  const { Today, Queue, Due, Done } = plan
  const fresh = Queue.filter((id) => !Object.hasOwn(Due, id)).length
  const late = Queue.filter((id) => Due[id] < Today).length
  const today = localDate(Today)
  const lookup = new Map(cards.map((q) => [q.ID, q]))
  const groups = [{ date: today, ids: Queue }]
  const forecast = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today)
    date.setDate(today.getDate() + i + 1)
    const ids = Object.keys(Due).filter((id) => localDate(Due[id]).getTime() === date.getTime())
    groups.push({ date, ids })
    const count = ids.length
    return `<button data-day="${i + 1}" aria-expanded="false" class="forecastDay ${
      count ? 'planned' : ''
    }" title="${shortDate.format(date)} · ${count} scheduled">
      <span>${weekday.format(date)}</span><b>${count}</b></button>`
  })
  panel.innerHTML = `<button id="todayHeading" data-day="0" aria-expanded="false">
    <span><strong>Daily review</strong> <time datetime="${Today}">${displayDate(
    Today
  )}</time> ⌄</span>
    <span class="todayBreakdown">
      ${late ? `<span>${late} overdue</span> · ` : ''}${
    Queue.length - fresh - late
  } due today · ${fresh} new · ${Done} done
    </span>
  </button>
  <section class="forecast"><small>Next 7 days · scheduled reviews</small>
    <div>${forecast.join('')}</div>
  </section>
  <button id="reviewToday">${
    Queue.length ? `Review today · ${Queue.length} →` : 'All done today ✓'
  }</button><section id="dayList" hidden></section>`
  document.getElementById('reviewToday').onclick = () => openCard(true)
  const list = document.getElementById('dayList')
  const buttons = panel.querySelectorAll('[data-day]')
  for (const button of buttons) {
    button.onclick = () => {
      const expanded = button.getAttribute('aria-expanded') === 'true'
      buttons.forEach((b) => b.setAttribute('aria-expanded', 'false'))
      list.hidden = expanded
      if (expanded) return
      button.setAttribute('aria-expanded', 'true')
      const day = +button.dataset.day
      const { date, ids } = groups[day]
      const heading = document.createElement('strong')
      heading.textContent =
        shortDate.format(date) +
        ' · ' +
        (ids.length ? (day ? 'Scheduled reviews' : 'Today’s questions') : 'No questions scheduled')
      list.replaceChildren(heading)
      for (const id of ids) {
        const item = document.createElement('button')
        const q = lookup.get(id)
        const tag = document.createElement('b')
        tag.textContent = id
        item.append(tag, q.Prompt)
        item.onclick = () => openCard(day === 0, id)
        list.append(item)
      }
    }
  }
}

// Recheck on local date rollover, including after laptop sleep. Only fetch
// scheduling metadata until the user opens the private course.
export function watchDay(api, receive, notice) {
  let day = '',
    busy = false
  async function check() {
    const current = new Date().toDateString()
    if (document.hidden || day === current || busy) return
    busy = true
    try {
      const data = await api('course/schedule')
      receive(data)
      day = current
    } catch (err) {
      notice(err.message)
    } finally {
      busy = false
    }
  }
  document.addEventListener('visibilitychange', check)
  window.addEventListener('pageshow', check)
  setInterval(check, 30000)
  check()
}
