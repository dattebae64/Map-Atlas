// Keep the video library off Foundry's startup path. The file is also bundled
// in the offline edition so neither edition needs a CDN or upload service.
async function imageBlob(file,quality) {
  // Canvas exports a single frame. Reject animated containers before decoding.
  const header=new Uint8Array(await file.slice(0,128).arrayBuffer());
  const tag=new TextDecoder("latin1").decode(header);
  if(tag.startsWith("GIF") || tag.includes("avis") || tag.includes("WEBP"))
    throw Error("Анимация или уже готовый WebP.");
  if(tag.startsWith("\x89PNG")) {
    for(let i=8;i+8<=file.size;) {
      const chunk=new DataView(await file.slice(i,i+8).arrayBuffer());
      if(chunk.getUint32(4)===0x6163544c) throw Error("Анимированный PNG оставлен без изменений.");
      if(chunk.getUint32(4)===0x49444154) break;
      i+=12+chunk.getUint32(0);
    }
  }
  const bitmap=await createImageBitmap(file);
  const {width,height}=bitmap;
  const canvas=document.createElement("canvas");
  try {
    if(width>16383 || height>16383 || width*height>134217728)
      throw Error("Изображение слишком велико. Масштаб карты сохранён, файл пропущен.");
    canvas.width=width;
    canvas.height=height;
    const ctx=canvas.getContext("2d");
    if(!ctx || ctx.isContextLost()) throw Error("Недостаточно памяти для карты.");
    ctx.drawImage(bitmap,0,0);
    bitmap.close();
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",quality/100));
    if(ctx.isContextLost() || !blob?.size || blob.type!=="image/webp") throw Error("WebP не создан.");
    return {blob,width,height};
  } finally {
    bitmap.close();
    canvas.width=canvas.height=0;
  }
}

async function movie(file,destination,quality,signal,progress) {
  const m=await import("./vendor/mediabunny.min.mjs");
  const input=new m.Input({source:new m.BlobSource(file),formats:[m.MP4,m.QTFF,m.MATROSKA,m.OGG]});
  let stream,conversion;
  const cancel=()=>conversion.cancel().catch(()=>{});
  try {
    const videos=await input.getVideoTracks();
    if(videos.length!==1) throw Error("Нужна одна видеодорожка.");
    const audio=await input.getAudioTracks();
    const duration=await input.computeDuration();
    const width=await videos[0].getDisplayWidth(),height=await videos[0].getDisplayHeight();
    signal.throwIfAborted();
    stream=await destination.createWritable();
    const output=new m.Output({format:new m.WebMOutputFormat(),target:new m.StreamTarget(stream,{chunked:true})});
    conversion=await m.Conversion.init({
      input,output,tracks:"all",showWarnings:false,
      video:{codec:"vp9",quality:new m.Quality(quality/100),forceTranscode:true,alpha:"keep"},
      audio:{codec:"opus",quality:new m.Quality({bitrate:128000})}
    });
    if(!conversion.isValid || conversion.discardedTracks.length)
      throw Error("Браузер не может сохранить все дорожки. Проверь поддержку кодеков.");
    signal.throwIfAborted();
    signal.addEventListener("abort",cancel,{once:true});
    conversion.onProgress=progress;
    await conversion.execute();
    signal.throwIfAborted();
    const check=new m.Input({source:new m.BlobSource(await destination.getFile()),formats:[m.WEBM]});
    try {
      const [track]=await check.getVideoTracks();
      if(!track || await track.getCodec()!=="vp9" || await track.getDisplayWidth()!==width ||
         await track.getDisplayHeight()!==height || (await check.getAudioTracks()).length!==audio.length ||
         !(Math.abs(await check.computeDuration()-duration)<Math.max(.25,duration*.005)))
        throw Error("Изменились размер, длительность или число дорожек WebM.");
      const sample=await new m.VideoSampleSink(track).getSample(await track.getFirstTimestamp());
      if(!sample) throw Error("Не удалось прочитать видеокадр WebM.");
      sample.close();
    } finally {check.dispose();}
  } catch(e) {
    if(stream && !stream.locked) await stream.abort().catch(()=>{});
    throw e;
  } finally {
    signal.removeEventListener("abort",cancel);
    input.dispose();
  }
}

export async function encodeMedia(file,destination,quality,signal,progress) {
  if(!Number.isInteger(quality) || quality<1 || quality>100) throw Error("Качество от 1 до 100.");
  if(destination.name.endsWith(".webm")) return movie(file,destination,quality,signal,progress);
  const {blob,width,height}=await imageBlob(file,quality);
  signal.throwIfAborted();
  const stream=await destination.createWritable();
  await blob.stream().pipeTo(stream,{signal});
  const saved=await destination.getFile();
  const check=await createImageBitmap(saved);
  const valid=saved.size===blob.size && check.width===width && check.height===height;
  check.close();
  if(!valid)
    throw Error("Размеры WebP изменились.");
}
