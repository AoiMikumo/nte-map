'use strict';
importScripts('../core/image-watermark.js');
self.onmessage=async({data:{bitmap,author}})=>{
 try{
  const canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(bitmap,0,0);bitmap.close();
  const blob=await ImageWatermark.exportSignPNG(canvas,author);
  self.postMessage({blob});
 }catch(error){self.postMessage({error:error.message})}
};
