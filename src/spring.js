import {startScrollTail,startSpringScale} from './start-scroll-motion.js'
import {homePanAxis} from './home-gesture.js'
import {contains} from './contact-tilt.js'
import {themeOvershootPose,themeOvershootDuration,themeOvershootLimit,themePanLag,themeCoastRate,themeCoastDuration} from './theme-scroll-motion.js'
import {createEdgeWheel,wheelAxis} from './trackpad.js'
import {attachTouchEdge} from './touch-edge.js'
// Android and iOS keep their own scrolling; touch-edge.js adds the stretch at its ends.
const desktopMotion = '(prefers-reduced-motion: no-preference)'
const nativeScrollOwners=new WeakSet()
export const mobileDevice = navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const atEdge = (node, down) => down
  ? node.scrollHeight - node.clientHeight - node.scrollTop <= 1
  : node.scrollTop <= 1

export function attachSpring(scroller, {nativeStart = false,momentum = false,touchPan = false,coast} = {}) {
  if (!scroller) return () => {}
  if(nativeStart||momentum)nativeScrollOwners.add(scroller)
  const desktop = matchMedia(desktopMotion), edgeWheel = createEdgeWheel()
  let surface, originalTranslate, originalScale, originalOrigin, frame, drag,revision=0,coasting=false
  let offset = 0, pullDistance = 0, velocity = 0, previous = 0, releaseAt = 0, releaseOffset, suppressClick = false
  let panFrame,panRevision=0,pan=[]

  function stopPan(){panRevision++;cancelAnimationFrame(panFrame);panFrame=undefined;pan=[]}
  function present(delta,event,ended){
    pan.push([event.timeStamp+themePanLag,delta,ended,event])
    if(panFrame!==undefined)return
    const owner=panRevision
    const tick=now=>{
      if(owner!==panRevision)return
      panFrame=undefined
      while(pan.length&&pan[0][0]<=now){
        const[at,pixels,previousDrag,release]=pan.shift()
        moveBy(pixels)
        if(previousDrag)finish(previousDrag,release,at)
        if(owner!==panRevision)return
      }
      if(pan.length)panFrame=requestAnimationFrame(tick)
    }
    panFrame=requestAnimationFrame(tick)
  }

  function reset() {
    revision++
    coasting=false
    cancelAnimationFrame(frame)
    if (surface) {
      surface.style.translate = originalTranslate
      if (nativeStart||momentum) { surface.style.scale = originalScale; surface.style.transformOrigin = originalOrigin }
    }
    frame = surface = undefined
    offset = pullDistance = velocity = 0
    releaseOffset = undefined
  }

  function paint() {
    surface.style.translate = `0 ${offset}px`
    if (nativeStart) {
      surface.style.scale = `1 ${startSpringScale(offset,scroller.clientWidth)}`
      surface.style.transformOrigin = `0 ${offset>0?0:scroller.scrollTop+scroller.clientHeight}px`
    }
  }

  function tick(now) {
    if(!canManipulate())return
    if (surface !== scroller.firstElementChild) return reset()
    const step = Math.min((now - previous) / 1000, .032)
    previous = now
    if (now >= releaseAt) {
      if (nativeStart) {
        releaseOffset ??= offset
        offset = releaseOffset * startScrollTail(now-releaseAt)
        if (!offset) return reset()
        paint()
        frame = requestAnimationFrame(tick)
        return
      }
      velocity -= (190 * offset + 23 * velocity) * step
      offset += velocity * step
      if (Math.abs(offset) < .2 && Math.abs(velocity) < 2) return reset()
      paint()
    }
    frame = requestAnimationFrame(tick)
  }

  function pull(pixels, hold = false, delay) {
    const child = scroller.firstElementChild
    if (!(child instanceof HTMLElement)) return
    if (surface !== child) {
      reset()
      surface = child
      originalTranslate = child.style.translate
      if (nativeStart||momentum) { originalScale = child.style.scale; originalOrigin = child.style.transformOrigin }
    }
    const limit = nativeStart ? scroller.clientHeight*.1575 : Math.min(80, scroller.clientHeight * .14)
    const next = nativeStart && hold ? pullDistance+pixels : offset + pixels * .38 * (1 - Math.min(Math.abs(offset) / limit, .95))
    if (hold && offset && Math.sign(next) !== Math.sign(offset)) {
      reset()
      scroller.scrollTop -= nativeStart ? next : pixels
      return
    }
    offset = Math.max(-limit, Math.min(limit, next))
    if(nativeStart)pullDistance=hold?next:offset
    velocity = 0
    releaseOffset = undefined
    paint()
    releaseAt = hold ? Infinity : performance.now() + (delay ?? (nativeStart?56:48))
    if (frame === undefined) {
      previous = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }

  function nested(target, down) {
    if (!(target instanceof Element)) return true
    if (target.closest('select, textarea, input, [data-native-scroll], .app-bar')) return true
    for (let node = target; node && node !== scroller; node = node.parentElement) {
      if(nativeScrollOwners.has(node))return true
      if (!node.clientHeight) continue
      const { overflowY, overscrollBehaviorY } = getComputedStyle(node)
      if (/^(auto|scroll|overlay)$/.test(overflowY) &&
          (overscrollBehaviorY !== 'auto' || !atEdge(node, down))) return true
    }
    return false
  }

  function onWheel(event) {
    if(!canManipulate())return
    if(nativeStart&&scroller.scrollHeight<=scroller.clientHeight)return
    const { deltaY } = event
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey ||
        nested(event.target, deltaY > 0)) return
    if (wheelAxis(event) !== 'y') return
    if(momentum)stopPan()
    if(coasting||(nativeStart||momentum)&&frame!==undefined&&!offset)reset()
    const action = edgeWheel.step(event, scroller.clientHeight, { atEdge: atEdge(scroller, deltaY > 0), offset })
    if (action.kind === 'ignore') return
    if (event.cancelable) event.preventDefault()
    if (action.kind === 'absorb') return
    if (action.kind === 'release') {
      releaseAt = performance.now()
      releaseOffset = undefined
      return
    }
    if (action.kind === 'unwind') {
      const next = offset + action.pixels
      if (Math.sign(next) !== Math.sign(offset) || !next) {
        reset()
        scroller.scrollTop -= next
        return
      }
      offset = pullDistance = next
      velocity = 0
      releaseOffset = undefined
      paint()
      releaseAt = performance.now() + (nativeStart ? 56 : 48)
      return
    }
    pull(action.pixels, false, action.kind === 'impulse' ? 32 : undefined)
  }

  function abandonDrag() {
    drag = null
    if (offset && releaseAt === Infinity) releaseAt = performance.now() + (nativeStart ? 56 : 48)
  }

  function onDown(event) {
    if(!canManipulate())return
    if(nativeStart&&scroller.scrollHeight<=scroller.clientHeight)return
    if ((event.pointerType !== 'mouse' && !(touchPan && event.pointerType==='touch')) || event.button || event.defaultPrevented || nested(event.target, true)) return
    edgeWheel.reset()
    if(momentum)stopPan()
    const bounds=nativeStart||momentum?scroller.getBoundingClientRect?.():null
    if(coasting||(nativeStart||momentum)&&frame!==undefined&&!offset)reset()
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, last: event.clientY, active: false,
      top:bounds?.top??0,bottom:bounds?.bottom??scroller.clientHeight,left:bounds?.left??0,right:bounds?.right??scroller.clientWidth,started:event.timeStamp,lastMotion:event.timeStamp }
    if(nativeStart&&offset){pullDistance=offset;releaseAt=Infinity;releaseOffset=undefined}
    suppressClick = false
  }

  function moveBy(delta){
    if(!delta)return
    if (offset || atEdge(scroller, delta < 0)) pull(delta, true)
    else if(nativeStart){
      const before=scroller.scrollTop
      scroller.scrollTop-=delta
      const residual=delta-(before-scroller.scrollTop)
      if(residual)pull(residual,true)
    } else scroller.scrollTop -= delta
  }

  function onMove(event) {
    if(!canManipulate())return
    // Chromium can deliver the last inside samples on an outside parent move.
    // Apply their own coordinates/times before filtering the parent at the glass.
    const points=(nativeStart||momentum)&&event.getCoalescedEvents?.()
    for(const point of points||[])onMovePoint(point)
    onMovePoint(event)
    if(points?.length&&drag?.active){event.preventDefault();event.stopPropagation()}
  }

  function onMovePoint(event) {
    if (!drag || event.pointerId !== drag.id) return
    if (event.pointerType === 'mouse' && !(event.buttons & 1)) return onUp(event)
    // A host mouse outside the emulator glass no longer supplies guest motion.
    // Keep the literal replay packets; only the phone manipulation stops there.
    if(nativeStart&&(event.clientX<drag.left||event.clientX>=drag.right||event.clientY<drag.top||event.clientY>=drag.bottom))return
    const clientY=event.clientY
    const x = Math.abs(event.clientX - drag.x), y = Math.abs(clientY - drag.y), slop=nativeStart||momentum?20*scroller.clientWidth/480:8
    if (!drag.active) {
      if(nativeStart){
        const axis=homePanAxis(event.clientX-drag.x,clientY-drag.y,scroller.clientWidth)
        if(axis==='horizontal'){abandonDrag();return}
        if(axis!=='vertical')return
      }else if(momentum){
        // The Theme fields retain a shallow horizontal drag. A vertical pan
        // wins once it passes the 20 px dead zone, even on a diagonal.
        if(x>slop*2&&y<=slop){abandonDrag();return}
        if(y<=slop)return
      }else{
        if (x > 8 && x > y) { abandonDrag(); return }
        if (y < slop || y < x * 1.2) return
      }
      drag.active = true
      if(nativeStart||momentum)drag.last=drag.y+Math.sign(clientY-drag.y)*slop
      scroller.setPointerCapture(event.pointerId)
    }
    const delta = clientY - drag.last
    if(delta)drag.lastMotion=event.timeStamp
    drag.last = clientY
    event.preventDefault()
    event.stopPropagation()
    suppressClick = true
    if(momentum)present(delta,event)
    else moveBy(delta)
  }

  function onUp(event) {
    if (!drag || event.pointerId !== drag.id) return
    // Taking touch capture from a child sends its loss through this scroller.
    // The finger is still down; only a loss on the scroller itself ends its pan.
    if(event.type==='lostpointercapture'&&event.target!==scroller)return
    // The recorded release is a real final coordinate, not an invented move.
    // Apply it even if Chromium coalesced the preceding movement packets.
    if((nativeStart||momentum)&&drag.active&&event.type==='pointerup'&&contains(drag,event)){
      const delta=event.clientY-drag.last
      if(delta){if(momentum)present(delta,event);else moveBy(delta);drag.last=event.clientY;drag.lastMotion=event.timeStamp}
    }
    const previousDrag=drag
    drag = null
    if (scroller.hasPointerCapture(event.pointerId)) scroller.releasePointerCapture(event.pointerId)
    if(momentum){
      if(previousDrag.active&&event.type==='pointerup')present(0,event,previousDrag)
      else{stopPan();finish(previousDrag,event,performance.now())}
    }else finish(previousDrag,event,performance.now())
    setTimeout(() => { suppressClick = false }, 0)
  }

  function finish(previousDrag,event,began){
    releaseAt = nativeStart ? performance.now()+56 : 0
    releaseOffset = undefined
    if((nativeStart||momentum)&&previousDrag.active&&!offset&&event.type==='pointerup'&&event.timeStamp-previousDrag.lastMotion<90){
      // A zero-offset held spring must not retain a second rAF owner that
      // could reset and cancel this new coast after its release delay.
      reset()
      const speed=(previousDrag.last-previousDrag.y)/Math.max(1,event.timeStamp-previousDrag.started)
      if(coast){coast(scroller,speed,began,id=>{frame=id;coasting=id!==undefined});return}
      // BA Theme26 flicks; its slower16/17 contacts do not. The1.5 boundary
      // is inferred between their observed.864 and1.930px/ms averages.
      const from=scroller.scrollTop,limit=scroller.scrollHeight-scroller.clientHeight,scale=scroller.clientWidth/480
      const edgeDistance=speed<0?limit-from:from
      // The shorter Theme flicks in 04a84d7c reach the nearby edge in
      // either direction. BA16 has the same speed farther from the edge.
      const nearby=momentum&&Math.abs(speed)>.55*scale&&edgeDistance<=Math.abs(speed)*170
      if(nearby||Math.abs(speed)>(nativeStart ? .35 : 1.5)*scale){
        const distance=-speed*(nearby&&Math.abs(speed)<=1.5*scale?170:100),owner=revision,duration=momentum?themeCoastDuration:200
        const child=scroller.firstElementChild,strength=momentum&&distance>0&&child instanceof HTMLElement?Math.min(1,Math.max(0,from+distance-limit)/(themeOvershootLimit*scroller.clientWidth/480)):0
        const edge=strength?(momentum?(limit-from)/Math.abs(speed*themeCoastRate):200*(1-Math.cbrt(Math.max(0,1-(limit-from)/distance)))):0
        if(strength){surface=child;originalTranslate=surface.style.translate;originalScale=surface.style.scale;originalOrigin=surface.style.transformOrigin}
        coasting=true
        const coast=now=>{
          if(owner!==revision)return
          const elapsed=Math.max(0,now-began),t=Math.min(1,elapsed/duration)
          scroller.scrollTop=Math.max(0,Math.min(limit,from+distance*(momentum?t:1-(1-t)**3)))
          if(strength){const[s,y]=themeOvershootPose(elapsed-edge,strength);offset=y*scroller.clientWidth/480;surface.style.translate=`0 ${offset}px`;surface.style.scale=`1 ${s}`;surface.style.transformOrigin=`0 ${scroller.scrollTop}px`}
          if(elapsed<Math.max(duration,edge+(strength?themeOvershootDuration:0)))frame=requestAnimationFrame(coast);else reset()
        }
        frame=requestAnimationFrame(coast)
      }
    }
  }

  function onClick(event) {
    if (!suppressClick) return
    suppressClick = false
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const onBlur = () => { if (drag) onUp({pointerId: drag.id});if(momentum){stopPan();reset()} }
  function canManipulate(){
    if(nativeStart||momentum||/^(auto|scroll|overlay)$/.test(getComputedStyle(scroller).overflowY))return true
    onBlur();reset();return false
  }

  let detachEdge
  function bindTouch(enabled) {
    detachEdge?.()
    detachEdge = enabled ? attachTouchEdge(scroller, {
      offset: () => offset,
      grab() { pullDistance = offset; releaseAt = Infinity; releaseOffset = undefined },
      drag(delta) { if (canManipulate()) moveBy(delta) },
      release() { releaseAt = performance.now() + (nativeStart ? 56 : 0); releaseOffset = undefined },
      bounce(pixels) { if (canManipulate()) pull(pixels, false, 32) }
    }) : undefined
    if (!enabled) reset()
  }

  function bind(enabled) {
    if (mobileDevice) return bindTouch(enabled)
    if(touchPan)scroller.style.touchAction=enabled?'none':''
    const method = enabled ? 'addEventListener' : 'removeEventListener'
    scroller[method]('wheel', onWheel, { passive: false })
    scroller[method]('pointerdown', onDown)
    scroller[method]('pointermove', onMove)
    window[method]('pointerup', onUp, true)
    window[method]('pointercancel', onUp, true)
    window[method]('blur', onBlur)
    scroller[method]('lostpointercapture', onUp)
    scroller[method]('click', onClick, true)
    if (!enabled) { drag = null;edgeWheel.reset();stopPan();reset() }
  }

  function sync() { bind(desktop.matches) }
  const session=momentum&&scroller.closest('.route-session'),content=momentum&&scroller.closest('.content')
  const observer = new MutationObserver(records=>{
    if(records.some(record=>record.type==='childList')||session?.hidden||session?.dataset.active==='false'||content?.inert){drag=null;stopPan();reset()}
  })
  if (scroller.firstElementChild) observer.observe(scroller.firstElementChild, { childList: true })
  if(session)observer.observe(session,{attributes:true,attributeFilter:['hidden','data-active']})
  if(content)observer.observe(content,{attributes:true,attributeFilter:['inert']})
  desktop.addEventListener('change', sync)
  sync()
  return () => {
    if(nativeStart||momentum)nativeScrollOwners.delete(scroller)
    observer.disconnect()
    desktop.removeEventListener('change', sync)
    bind(false)
  }
}
