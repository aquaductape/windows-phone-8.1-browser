import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from 'solid-js'
import {bareModes, capsAt, nearestKey, padKeys, releaseSlop, sideNames, sides, startLayout} from './keyboard-layout.js'
import './keyboard.css'

const layouts = [
  ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
  ['1234567890', '@#$%&*()-\\', '!;:\'"?/'],
  ['1234567890', '^[]{}<>€£¥', '•-+=_~|'],
]
const accents = {
  a: 'àáâãäåæā', c: 'çćč', e: 'èéêëēę', i: 'ìíîïī', n: 'ñń',
  o: 'òóôõöøœō', s: 'ßśš', u: 'ùúûüū', y: 'ýÿ', z: 'źżž',
  '.': ',?!:;…', ',': '„“”‘’', '$': '¢£€¥', '0': '°', '-': '–—',
}
const words = ('I the and you that for are with this have from what when where how can will would there ' +
  'their your they not just more some like about take come time work good great thanks hello hey ' +
  'yes no okay see later today tomorrow tonight again please sounds perfect love well right now ' +
  'meet meeting going home drive trip rain trail coast camera photos music playlist weekend ' +
  'message search help happy hope morning afternoon friend people place Maya Eli Nora Sam ' +
  'be been but do did does don’t get got has here in is it let me my of on or our out really she so ' +
  'thank then them these think to too us very want was we were which who why won’t you’re ' +
  'beautiful before best birthday call could day dinner enjoy fine fun give glad go had ' +
  'hear hiking house know late leave look lunch make much need nice night okay only over ' +
  'park phone picture ready say send soon sorry still sure tell than things thought together ' +
  'tonight try two until use wait walk way weather welcome wonderful working world').split(' ')
const predictions = { see: ['you', 'the', 'if'], thank: ['you', 'you!', 'you.'], how: ['are', 'is', 'was'],
  good: ['morning', 'night', 'luck'], I: ['am', 'will', 'have'], love: ['you', 'it', 'the'],
  sounds: ['good', 'great', 'perfect'], meet: ['you', 'at', 'me'] }

function swipeWord(path) {
  let best = path, score = 0
  for (const word of words) {
    const letters = word.toLowerCase().replace(/(.)\1+/g, '$1')
    if (letters === path) return word
    if (letters[0] !== path[0] || letters.at(-1) !== path.at(-1)) continue
    let position = 0
    for (const letter of path) if (letter === letters[position]) position++
    if (position === letters.length && position > score && position / path.length >= .42) {
      best = word
      score = position
    }
  }
  return best
}

export default function Keyboard(props) {
  const [layout, setLayout] = createSignal(untrack(() => startLayout(props.mode)))
  const bare = () => !!bareModes[props.mode]
  // Text, recipient and search keep the page across field changes; the contact-form layouts always start on theirs.
  let lastMode = untrack(() => props.mode)
  createEffect(() => props.mode, mode => {
    if (bareModes[mode] || bareModes[lastMode]) setLayout(startLayout(mode))
    lastMode = mode
  })
  const [manualCase, setManualCase] = createSignal(null)
  const [preview, setPreview] = createSignal(null)
  const [alternates, setAlternates] = createSignal(null)
  const [selected, setSelected] = createSignal('')
  const [trace, setTrace] = createSignal('')
  let board, held, holdTimer, repeatTimer, lastShift = 0

  const before = createMemo(() => (props.value || '').slice(0, props.caret ?? props.value?.length))
  const automaticCase = createMemo(() => capsAt(props.mode, props.capitalize, before()))
  // A new token only when automatic capitalization changes. Manual shift lasts
  // through the current sentence boundary; Caps Lock survives every boundary.
  const caseBoundary = createMemo(() => ({upper: automaticCase()}))
  const shift = createMemo(() => {
    const manual = manualCase(), boundary = caseBoundary()
    return manual?.value === 2 ? 2 : manual?.boundary === boundary ? manual.value : boundary.upper ? 1 : 0
  })
  const setShift = update => setManualCase({value: typeof update === 'function' ? update(shift()) : update, boundary: caseBoundary()})
  const prefix = createMemo(() => before().match(/[\p{L}’']+$/u)?.[0] || '')
  const suggestions = createMemo(() => {
    const start = prefix().toLowerCase()
    if (!start) return before().trim() ? predictions[before().trim().split(/\s+/).at(-1)] || [] : []
    const candidates = start === 'h' ? ['has', 'have', 'had', 'here', 'how', 'hey', 'hello'] : words.filter(word => word.toLowerCase().startsWith(start))
    return [...new Set(candidates.length ? candidates : props.mode === 'plain' ? [] : [prefix()])].slice(0, 7).map(word =>
      shift() === 2 ? word.toUpperCase() : /^[A-Z]/.test(prefix()) ? word[0].toUpperCase() + word.slice(1) : word)
  })
  function chooseWord(word) {
    if (shift() === 2) word = word.toUpperCase()
    else if (shift() || /^[A-Z]/.test(prefix())) word = word[0].toUpperCase() + word.slice(1)
    props.onWord?.(word)
    if (shift() === 1) setShift(0)
  }
  function write(character) {
    props.onKey(!layout() && shift() ? character.toUpperCase() : character)
    if (!layout() && shift() === 1) setShift(0)
  }
  function press(key) {
    if (key === 'shift') {
      if (layout()) return setLayout(layout() === 1 ? 2 : 1)
      const now = performance.now()
      setShift(current => current === 2 ? 0 : lastShift && now - lastShift < 380 ? 2 : current ? 0 : 1)
      lastShift = now
    } else if (key === 'symbols') setLayout(layout() ? 0 : 1)
    else if (key === 'emoji') return
    else if (key === 'Space' || key === 'Enter' || key === 'Backspace') props.onKey(key)
    else write(key)
  }
  function clearTimers() {
    clearTimeout(holdTimer)
    clearTimeout(repeatTimer)
  }
  function release() {
    clearTimers()
    held?.el.removeAttribute('data-pressed')
    held = undefined
    setPreview(null)
    setAlternates(null)
    setSelected('')
    setTrace('')
  }
  // The key under a point: the key itself, or the nearest one for a gap or padding in the key block (never the strip).
  function keyAt(x, y, target = document.elementFromPoint(x, y)) {
    const hit = target?.closest('[data-key]')
    if (hit) return hit
    const bounds = board.getBoundingClientRect()
    if (!target || !board.contains(target) || target.closest('.soft-keyboard-toolbar') || y > bounds.bottom) return null
    const keys = [...board.querySelectorAll('[data-key]')]
    return keys[nearestKey(keys.map(key => key.getBoundingClientRect()), x, y, bounds.width / 80)]
  }
  function down(event) {
    if (event.button !== 0) return
    event.preventDefault() // a touch anywhere on the keyboard must not move focus out of the field
    const key = keyAt(event.clientX, event.clientY, event.target)
    if (!key) return
    if (held && held.id !== event.pointerId) up({ pointerId: held.id, clientX: held.x, clientY: held.y })
    clearTimers()
    const bounds = board.getBoundingClientRect(), rect = key.getBoundingClientRect()
    held = { id: event.pointerId, key: key.dataset.key, el: key, x: event.clientX, y: event.clientY,
      path: key.dataset.letter || '', points: [], repeated: false, accents: false }
    key.setAttribute('data-pressed', '')
    board.setPointerCapture(event.pointerId)
    if (props.mode === 'phone') {
      if (held.key === '0') holdTimer = setTimeout(() => { if (held) held.plus = true }, 440)
    } else if (key.dataset.letter || [...held.key].length === 1) {
      setPreview({ letter: !layout() && shift() ? held.key.toUpperCase() : held.key,
        x: rect.left - bounds.left + rect.width / 2, y: rect.top - bounds.top })
      const choices = accents[held.key]
      if (choices) holdTimer = setTimeout(() => {
        if (!held) return
        held.accents = true
        setPreview(null)
        setSelected(held.key)
        setAlternates({ letters: [held.key, ...choices], x: Math.max(4, Math.min(rect.left - bounds.left,
          bounds.width - (choices.length + 1) * bounds.width * .087 - 4)), y: rect.top - bounds.top })
      }, 440)
    }
    if (held.key === 'Backspace') {
      props.onKey('Backspace')
      held.repeated = true
      const erase = () => {
        props.onKey('Backspace')
        repeatTimer = setTimeout(erase, 65)
      }
      repeatTimer = setTimeout(erase, 420)
    }
  }
  function move(event) {
    if (held?.id !== event.pointerId) return
    if (held.accents) {
      const key = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-alternate]')
      if (key) setSelected(key.dataset.alternate)
      return
    }
    if (Math.hypot(event.clientX - held.x, event.clientY - held.y) < 10) return
    clearTimeout(holdTimer)
    setPreview(null)
    if (!held.path || layout()) return
    const bounds = board.getBoundingClientRect()
    held.points.push(`${event.clientX - bounds.left},${event.clientY - bounds.top}`)
    setTrace(held.points.slice(-18).join(' '))
    const letter = keyAt(event.clientX, event.clientY)?.dataset.letter
    if (letter && letter !== held.path.at(-1)) held.path += letter
  }
  function up(event) {
    if (held?.id !== event.pointerId) return
    const current = held
    if (current.plus) props.onKey('+')
    else if (current.accents) write(selected() || current.key)
    else if (!current.repeated) {
      if (props.onWord && current.path.length > 2 && new Set(current.path).size > 2) chooseWord(swipeWord(current.path))
      else {
        const moved = Math.hypot(event.clientX - current.x, event.clientY - current.y)
        if (moved < 45) press(moved < board.getBoundingClientRect().width * releaseSlop ? keyAt(event.clientX, event.clientY)?.dataset.key ?? current.key : current.key)
      }
    }
    release()
  }
  onSettled(() => () => clearTimers())

  const key = (character, symbols) => <button type="button" data-key={character}
    data-letter={symbols ? undefined : character}
    onClick={event => { if (!event.detail) write(character) }}>
    {symbols || !shift() ? character : character.toUpperCase()}
  </button>
  const command = (value, label, content, extra) => <button type="button" data-key={value}
    class={['soft-keyboard-command', extra]} aria-label={label}
    onClick={event => { if (!event.detail) press(value) }}>{content}</button>

  const backspace = () => command('Backspace', 'Backspace', <img class="keyboard-backspace-glyph" src="/native/keyboard-backspace.svg" width="49" height="34" alt="" draggable="false"/>, 'soft-keyboard-delete')

  return <section class="soft-keyboard" data-mode={props.mode} data-bare={bare() ? '' : undefined} aria-label="On-screen keyboard" ref={element => { board = element }}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={release}
    onContextMenu={event => event.preventDefault()}>
    <Show when={!bare()}><div class={['soft-keyboard-toolbar', {'soft-keyboard-plain': !props.onPaste}]}>
      <Show when={props.onPaste}><button type="button" class="soft-keyboard-paste" aria-label="Paste" onPointerDown={event => event.preventDefault()} onClick={() => props.onPaste()}>
        <img class="keyboard-paste-glyph" src="/native/keyboard-paste.svg" width="48" height="48" alt="" draggable="false"/>
      </button></Show>
      <div class="soft-keyboard-suggestions" aria-label="Word suggestions">
        <Show when={props.onWord && props.mode !== 'recipient'}>
          <For each={suggestions()}>{word => <button type="button"
            onPointerDown={event => event.preventDefault()} onClick={() => chooseWord(word)}>{word}</button>}</For>
        </Show>
      </div>
    </div></Show>
    <Show when={props.mode === 'phone'} fallback={<>
    <For each={layouts}>{(rows, index) => <Show when={layout() === index()}>
      <div class="soft-keyboard-rows">
        <div class="soft-keyboard-row">{[...rows[0]].map(character => key(character, index()))}</div>
        <div class={['soft-keyboard-row', { 'soft-keyboard-inset': !index() }]}>{[...rows[1]].map(character => key(character, index()))}</div>
        <div class="soft-keyboard-row">
          <button type="button" class="soft-keyboard-command" data-key="shift"
            aria-label={index() ? 'More symbols' : 'Shift'} aria-pressed={String(!index() && !!shift())}
            data-caps={shift() === 2 ? '' : undefined} onClick={event => { if (!event.detail) press('shift') }}>
            <Show when={index()} fallback={<svg class="keyboard-shift-glyph" viewBox="0 0 22 27" aria-hidden="true"><path d={shift()===2?'M11 21V3M2 12L11 3L20 12M2 25.5H20':'M11 25.5V3M2 12L11 3L20 12'}/></svg>}>
              <svg class="soft-keyboard-symbol-page" viewBox="0 0 30 24" aria-hidden="true"><path d={index() === 1 ? 'M3 12H26M17 3L26 12L17 21' : 'M27 12H4M13 3L4 12L13 21'}/></svg>
            </Show>
          </button>
          {[...rows[2]].map(character => key(character, index()))}
          {backspace()}
        </div>
      </div>
    </Show>}</For>
    <div class="soft-keyboard-row soft-keyboard-bottom">
      {command('symbols', layout() ? 'Letters' : 'Numbers and symbols', <>{layout() ? 'abcd' : props.mode === 'recipient' ? '123' : '&123'}</>, 'soft-keyboard-symbols')}
      <Show when={sides[props.mode]} fallback={<>
        <button type="button" data-key="emoji" class="soft-keyboard-command soft-keyboard-emoji" aria-label="Emoji" aria-disabled="true">
          <svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11"/><path d="M8 16Q14 24 20 16"/><circle cx="10" cy="10" r=".7"/><circle cx="18" cy="10" r=".7"/></svg>
        </button>
        {command(',', 'Comma', ',', 'soft-keyboard-comma')}
      </>}>
        <For each={sides[props.mode]}>{key => command(key, sideNames[key], key, key === '.com' ? 'soft-keyboard-wide' : 'soft-keyboard-comma')}</For>
      </Show>
      {command('Space', 'Space', 'space', 'soft-keyboard-space')}
      {command('.', 'Period', '.', 'soft-keyboard-period')}
      {command('Enter', props.mode==='music-search'?'Search':props.mode==='url'?'Go':props.enterLabel || 'Enter', <svg viewBox="0 0 30 25" aria-hidden="true"><path d={props.mode==='url'?'M4 12.5H22 M16 5.5L22 12.5L16 19.5':props.mode==='music-search'?'M3 13H26 M17 4L26 13L17 22':'M26 3V15H5 M12 8L5 15L12 22'}/></svg>, props.mode === 'url' ? 'soft-keyboard-enter soft-keyboard-go' : 'soft-keyboard-enter')}
    </div>
    </>}>
      <div class="soft-keyboard-keypad"><For each={padKeys}>{key => typeof key === 'string' ? key === 'Backspace'
        ? backspace()
        : key === 'Space' ? command('Space', 'Space', <svg class="keypad-space" viewBox="0 0 28 10" aria-hidden="true"><path d="M1 0V9H27V0"/></svg>)
        : <button type="button" class="soft-keyboard-pad" data-key={key} aria-label={key === '-' ? 'Hyphen' : key === '.' ? 'Period' : key} onClick={event => { if (!event.detail) write(key) }}><i/></button>
        : <button type="button" class="soft-keyboard-pad" data-key={key[0]} aria-label={key[0]} onClick={event => { if (!event.detail) write(key[0]) }}><b>{key[0]}</b>{key[1] && <small>{key[1]}</small>}</button>}</For></div>
    </Show>
    <Show when={preview()}>{item => <div class="soft-keyboard-preview" aria-hidden="true"
      style={{ left: `${item().x}px`, top: `${item().y}px` }}>{item().letter}</div>}</Show>
    <Show when={alternates()}>{item => <div class="soft-keyboard-alternates" aria-label="Accented characters"
      style={{ left: `${item().x}px`, top: `${item().y}px` }}>
      <For each={item().letters}>{letter => <span data-alternate={letter}
        class={{ selected: selected() === letter }}>{shift() ? letter.toUpperCase() : letter}</span>}</For>
    </div>}</Show>
    <svg class="soft-keyboard-trace" aria-hidden="true"><polyline points={trace()} /></svg>
  </section>
}
