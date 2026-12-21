// The tab icon is the Windows logo on a tile; recolour the tile with the picked accent.
const link=document.querySelector('link[rel="icon"]');
let source;
export function tintFavicon(accent){
  if(!link)return;
  (source??=fetch(link.href).then(r=>r.text())).then(svg=>{
    link.href='data:image/svg+xml,'+encodeURIComponent(svg.replace(/(<rect[^>]*fill=")[^"]*/,`$1${accent}`));
  },()=>{});
}
