const scrollable=node=>node.scrollHeight-node.clientHeight>1;
const atEdge=(node,down)=>down?node.scrollHeight-node.clientHeight-node.scrollTop<=1:node.scrollTop<=1;
const scrolls=node=>/^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY)&&scrollable(node);

export const cancelContact=(target,pointerId)=>target.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId,pointerType:'touch',isPrimary:true}));

/**
 * Windows Phone's stretch at the ends of a list, for phones. The browser keeps scrolling and gliding; this only takes
 * over once a finger pulls past an end, or a glide runs into one.
 */
export function attachTouchEdge(scroller,{offset,grab,drag,release,bounce}){
  let touch,pointer,glide=false,top=0,at=0,speed=0;
  // Whether something between the finger and this scroller should move instead.
  function mine(down){
    for(let node=touch.target;node&&node!==scroller;node=node.parentElement){
      if(node.matches('select,input[type=range],[data-native-scroll]')||getComputedStyle(node).touchAction==='none')return false;
      if(scrolls(node)&&(getComputedStyle(node).overscrollBehaviorY!=='auto'||!atEdge(node,down)))return false;
    }
    return true;
  }
  function start(event){
    glide=false;
    // A page that fits has nothing to stretch: pulling it would carry its title and app bar along.
    if(event.touches.length>1||!scrolls(scroller)){end();return}
    const {clientX:x,clientY:y}=event.touches[0];
    touch={x,y,last:y,target:event.target,vertical:false,pulled:false,owned:false};
    // iOS and Android 12 have their own stretch; two at once would fight.
    scroller.style.overscrollBehaviorY='none';
    if(offset())grab();
  }
  function move(event){
    if(!touch)return;
    const {clientX,clientY}=event.touches[0],dx=Math.abs(clientX-touch.x),dy=Math.abs(clientY-touch.y);
    if(!touch.vertical){
      if(Math.max(dx,dy)<8)return;
      if(dx>=dy){end();return}
      touch.vertical=true;
    }
    const delta=clientY-touch.last;touch.last=clientY;
    if(!delta||!touch.owned&&!offset()&&!(atEdge(scroller,delta<0)&&mine(delta<0)))return;
    event.stopPropagation();
    if(event.cancelable){event.preventDefault();touch.owned=true}
    if(!touch.pulled){
      touch.pulled=true;
      // The browser tells a pressed control when scrolling takes its finger away; so must this.
      if(pointer)cancelContact(touch.target,pointer);
    }
    drag(delta);
  }
  function end(){
    if(!touch)return;
    glide=touch.vertical&&!touch.owned;touch=null;
    if(offset())release();
  }
  function scrolled(){
    const now=performance.now(),next=(scroller.scrollTop-top)/Math.max(1,now-at),recent=now-at<60;
    // The frame that arrives is cut short by the end, so the one before it tells how fast the glide was.
    const arriving=recent&&Math.sign(next)===Math.sign(speed)?Math.max(Math.abs(next),Math.abs(speed)):0;
    top=scroller.scrollTop;at=now;speed=recent?next:0;
    if(glide&&!touch&&arriving>.4&&atEdge(scroller,next>0)){glide=false;bounce(-Math.sign(next)*Math.min(150,arriving*60))}
  }
  const down=event=>{if(event.isPrimary)pointer=event.pointerId};
  const events=[['pointerdown',down,true],['touchstart',start,{passive:true}],['touchmove',move,{passive:false}],['touchend',end],['touchcancel',end],['scroll',scrolled,{passive:true}]];
  for(const [type,run,options]of events)scroller.addEventListener(type,run,options);
  return()=>{
    touch=null;scroller.style.overscrollBehaviorY='';
    for(const [type,run,options]of events)scroller.removeEventListener(type,run,options);
  };
}
