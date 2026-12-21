// Native Day view opens with the current time four hours below the top of the hour list (scrollTop in native px, 67.2 px per hour):
// at 5:03 PM the XDE reference shows 1 PM first (hour-4 plus the 3 minutes, hour-20 line at y666), and at 1:09 AM
// (2026-12-12 emulator, native/day-today.png) the list stays at 12 AM because it cannot scroll above the first hour.
export const hourHeight=67.2,leadHours=4;
export const dayScrollTop=(now=new Date())=>Math.max(0,(now.getHours()+now.getMinutes()/60-leadHours)*hourHeight);
// Native opens Day on today when the shown week contains it, otherwise on the first day of that week
// (XDE: a swiped-to week opened Monday Dec 28 while today was Dec 9).
export const dayOpening=(weekStart,today,expanded)=>{const d=n=>new Date(weekStart.getFullYear(),weekStart.getMonth(),weekStart.getDate()+n);return expanded>=0?d(expanded):today>=weekStart&&today<d(7)?today:weekStart};
