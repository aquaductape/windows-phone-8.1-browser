import {createHash} from 'node:crypto';

// Native manifest hashes are decoded BGRA bytes, rather than PNG file hashes.
export function hashBgraPixels({width,height,channels,pixels}) {
 const bgra=Buffer.alloc(width*height*4);
 for(let p=0;p<width*height;p++){
  bgra[p*4]=pixels[p*channels+2];bgra[p*4+1]=pixels[p*channels+1];
  bgra[p*4+2]=pixels[p*channels];bgra[p*4+3]=channels===4?pixels[p*channels+3]:255;
 }
 return createHash('sha256').update(bgra).digest('hex');
}

// Diagnostic full-display RGB difference. It intentionally does not mask the
// clock, mock content, or unknown stack; a low score alone is no fidelity proof.
export function comparePixels(a,b) {
 if(a.width!==b.width||a.height!==b.height)throw new Error('Native/browser screenshot dimensions differ');
 let absolute=0,changed=0;
 for(let p=0;p<a.width*a.height;p++){
  let max=0;
  for(let c=0;c<3;c++){
   const difference=Math.abs(a.pixels[p*a.channels+c]-b.pixels[p*b.channels+c]);
   absolute+=difference;max=Math.max(max,difference);
  }
  if(max>24)changed++;
 }
 return{width:a.width,height:a.height,meanAbsoluteRgbDifference:absolute/(a.width*a.height*3),
  fractionPixelsAbove24:changed/(a.width*a.height),threshold:24,exactPixelEqualityExpected:false};
}
