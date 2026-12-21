import {inflateSync} from 'node:zlib';

// Chromium screenshot PNGs use noninterlaced8-bit RGB/RGBA. Decode only this
// known test format; no renderer/canvas or production dependency is involved.
export function readScreenshot(buffer){
 if(!buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error('Expected PNG screenshot');
 const chunks=[];let width,height,channels;
 for(let offset=8;offset<buffer.length;){
  const length=buffer.readUInt32BE(offset),type=buffer.toString('ascii',offset+4,offset+8),data=buffer.subarray(offset+8,offset+8+length);
  if(type==='IHDR'){
   width=data.readUInt32BE(0);height=data.readUInt32BE(4);channels=data[9]===6?4:data[9]===2?3:0;
   if(data[8]!==8||data[12]!==0||!channels)throw new Error('Unsupported screenshot PNG format');
  }
  if(type==='IDAT')chunks.push(data);
  offset+=length+12;
 }
 const raw=inflateSync(Buffer.concat(chunks)),stride=width*channels,pixels=Buffer.alloc(stride*height);
 let source=0;
 const paeth=(a,b,c)=>{const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);return x<=y&&x<=z?a:y<=z?b:c};
 for(let row=0;row<height;row++){
  const filter=raw[source++];
  if(filter>4)throw new Error('Invalid PNG filter');
  for(let col=0;col<stride;col++){
   const target=row*stride+col,left=col>=channels?pixels[target-channels]:0,up=row?pixels[target-stride]:0,corner=row&&col>=channels?pixels[target-stride-channels]:0;
   const prediction=filter===0?0:filter===1?left:filter===2?up:filter===3?Math.floor((left+up)/2):paeth(left,up,corner);
   pixels[target]=(raw[source++]+prediction)&255;
  }
 }
 return{width,height,channels,pixels};
}

export function whiteInk(image,region,threshold=220){
 const{width,height,channels,pixels}=image;let left=width,top=height,right=0,bottom=0,count=0;
 for(let y=region.y;y<Math.min(height,region.y+region.height);y++)for(let x=region.x;x<Math.min(width,region.x+region.width);x++){
  const i=(y*width+x)*channels;
  if(pixels[i]<threshold||pixels[i+1]<threshold||pixels[i+2]<threshold||channels===4&&pixels[i+3]<threshold)continue;
  left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);count++;
 }
 if(!count)throw new Error(`No white text pixels in ${JSON.stringify(region)}`);
 return{left,top,right,bottom,count};
}
