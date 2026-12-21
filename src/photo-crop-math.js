// Crop geometry for PhotoCrop. Lengths are in frame-width units: the frame is 1 wide and `ratio` high, and the photo
// ({w,h} natural pixels) is scaled to cover it, so a portrait photo fits the frame height in the 1:2 Start background crop.
export const portraitRatio=582/292,portraitSize=[480,960];
/**
 * Returns {size: [w,h] of the scaled photo, limits: [x,y] drag travel each way from centred, rect: [sx,sy,sw,sh], the source
 * pixels inside the frame when the photo's centre is moved by `offset`}. Without a photo the frame itself is returned.
 */
export function cropGeometry(photo,ratio,[ox,oy]=[0,0]){
 if(!photo)return {size:[1,ratio],limits:[0,0],rect:null};
 const k=Math.max(1/photo.w,ratio/photo.h),w=photo.w*k,h=photo.h*k;
 return {size:[w,h],limits:[(w-1)/2,(h-ratio)/2],rect:[(w/2-.5-ox)/w*photo.w,(h/2-ratio/2-oy)/h*photo.h,photo.w/w,photo.h*ratio/h]};
}
/** The saved image: 480x960 for the portrait frame, otherwise a square of the cropped side limited to 64..640 px. */
export const cropOutput=(rect,portrait)=>portrait?portraitSize:Array(2).fill(Math.max(64,Math.min(640,Math.round(Math.min(rect[2],rect[3])))));
