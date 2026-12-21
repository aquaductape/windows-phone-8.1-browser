// Native NEW EVENT from Year view, recording e2af9269 (2026-12-12, + at 1000 ms, hardware Back at 3600 ms; 144 Hz capture, original PTS).
// Times are milliseconds after the release of + (open) or the press of Back (close). Heights are native px.
// Rows: leave = [ms, opacity, y] of the outgoing commands; commands = [ms, y] of the incoming ones; page = [ms, y offset of the page].
export const editorOpen={
  // The app bar fades and lifts 8 px for ~40 ms, swaps, and the Save/Cancel icons rise from below, overshoot 8 px, then settle (to ~448 ms).
  leave:[[0,1,0],[45,1,0],[59,.82,-4],[73,.73,-6],[87,.59,-8],[101,.48,-8],[122,.48,-8]],
  swapAt:122,
  commands:[[122,72],[136,47],[150,30],[164,17],[177,7],[191,1],[205,-4],[226,-7],[240,-8],[316,-8],[330,-7],[344,-6],[358,-5],[372,-3],[386,-2],[420,-1],[448,0]],
  // The page appears this long after the release, already 240 px up, and settles in ~285 ms.
  pageAt:330,
  page:[[0,240],[14,140],[28,107],[42,82],[56,63],[69,48],[90,36],[104,28],[118,21],[132,16],[146,12],[160,9],[181,7],[194,5],[222,3],[250,1],[278,0]],
};
export const editorClose={
  leave:[[0,1,0],[95,1,0],[108,.76,-5],[122,.64,-8],[136,.5,-8],[150,.36,-8],[171,.36,-8]],
  swapAt:158,
  commands:[[158,72],[164,50],[178,33],[192,19],[213,9],[227,2],[240,-3],[254,-6],[268,-8],[331,-8],[358,-7],[393,-5],[421,-4],[449,-2],[497,0]],
  // The page drops accelerating (same curve as the event details page's Back) and the Year view is back at 345 ms.
  page:[[0,0],[122,0],[136,1],[150,1],[164,2],[178,3],[192,5],[213,8],[227,11],[240,17],[254,25],[268,36],[282,53],[296,78],[317,113],[331,165]],
  doneAt:345,
};
// Web Animations keyframes with explicit offsets for a [ms, ...] table; `start` shifts the table so it can begin at a later event
// (the first row is held from 0 until its own time).
export const timeline=(rows,style,start=0)=>{
  const shifted=rows.map(row=>[row[0]-start,...row.slice(1)]);
  if(shifted[0][0]>0)shifted.unshift([0,...shifted[0].slice(1)]);
  const end=shifted.at(-1)[0];
  return {keyframes:shifted.map(row=>({offset:row[0]/end,...style(row)})),duration:end};
};
// Event details opened from Month (ev-dir2, original PTS) run the same command swap and page curves as NEW EVENT, with these delays,
// in ms after the first change (the old commands start to fade: 79.7 ms after the release, 59.3 ms after Back):
// the commands swap 49 ms later and the page arrives 256.7 ms later; on Back the swap follows after 63 and the view is back at 256.7.
// The page timer is set 9 ms early: mounting the page and its first frame cost ~9-20 ms in the browser (measured at rate 1).
export const monthDetails={swapAt:49,pageAt:248,backSwapAt:63,backDoneAt:248};
