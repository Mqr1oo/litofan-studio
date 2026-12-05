"use strict";

const winterStatuses = Object.freeze({
  received: "Primită", accepted: "Confirmată", printing: "În imprimare",
  ready: "Gata", completed: "Finalizată", cancelled: "Anulată"
});

function winterCover(width, height, imageWidth, imageHeight, zoom, x, y) {
  const scale = Math.max(width / imageWidth, height / imageHeight) * zoom;
  const w = imageWidth * scale, h = imageHeight * scale;
  return [(width - w) * (1 - x) / 2, (height - h) * (1 - y) / 2, w, h];
}

function winterSlotCount(layout, photos) {
  if (layout !== "single" || photos.length !== 1) return Math.max(1, photos.length);
  const image = photos[0].image;
  return Math.max(1, Math.min(4, Math.round(1068 * image.naturalHeight / (401 * image.naturalWidth))));
}

function winterBlend(pixels, width, height, count) {
  const span = Math.min(12, Math.floor(width / count / 10));
  for (let r = 0; r < height; r++) {
    for (let i = 0; i < count; i++) {
      const boundary = Math.floor(width * i / count);
      for (let d = 0; d < span; d++) {
        const t = d / span;
        const weight = .5 * (1 - t*t*(3 - 2*t));
        const a = (r*width + (boundary+width-1-d)%width)*4;
        const b = (r*width + boundary+d)*4;
        for (let c = 0; c < 3; c++) {
          const x = pixels[a+c], y = pixels[b+c];
          pixels[a+c] = x + (y-x)*weight;
          pixels[b+c] = y + (x-y)*weight;
        }
      }
    }
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const $ = id => document.getElementById(id);
  const flat = $("flat-view");
  const context = flat.getContext("2d",{willReadFrequently:true});
  const canvas = $("lamp-view");
  const model = "fulg";
  const config = window.WINTER_CONFIG || {};
  const transport = createTransport(config);
  const formatDate = new Intl.DateTimeFormat("ro-RO",{dateStyle:"medium",timeStyle:"short"});
  let photoCount=0, loading=false, busy=false, pending;
  let tracking, trackerTimer, turnstileReady, challenge="", widget;
  let preview;
  try { preview=createWinterPreview(canvas); } catch { preview=null; }
  canvas.hidden=!preview;
  flat.hidden=Boolean(preview);
  $("lamp-preview").classList.toggle("fallback",!preview);
  winterDemo(flat);
  preview?.setModel(model);
  preview?.update(flat);

  function compose(photos) {
    const single=photos[0].image;
    const layout=photos.length===1 && single.naturalWidth<single.naturalHeight ? "single" : "landscape";
    const count=winterSlotCount(layout,photos);
    context.fillStyle="#fff";
    context.fillRect(0,0,flat.width,flat.height);
    for (let index=0; index<count; index++) {
      const {image}=photos[index % photos.length];
      const from=Math.floor(flat.width*index/count), to=Math.floor(flat.width*(index+1)/count);
      const [x,y,w,h]=winterCover(to-from,flat.height,image.naturalWidth,image.naturalHeight,1,0,0);
      context.save();
      context.beginPath();
      context.rect(from,0,to-from,flat.height);
      context.clip();
      context.drawImage(image,from+x,y,w,h);
      context.restore();
    }
    const pixels=context.getImageData(0,0,flat.width,flat.height);
    winterBlend(pixels.data,flat.width,flat.height,count);
    context.putImageData(pixels,0,0);
    preview?.update(flat);
  }

  async function loadPhotos(files) {
    if (!files.length || loading) return;
    if (files.length>4) {
      $("photo-message").textContent="Alege cel mult patru fotografii.";
      return;
    }
    loading=true;
    $("photo-button").disabled=true;
    $("photo-message").textContent="";
    const urls=[];
    const photos=[];
    try {
      for (const file of files) {
        if (file.size>12*1024*1024 || (file.type && !file.type.startsWith("image/"))) throw Error("Alege o fotografie de cel mult 12 MB.");
        const image=new Image(), url=URL.createObjectURL(file);
        urls.push(url);
        image.src=url;
        try { await image.decode(); } catch { throw Error("Fotografia nu s-a putut deschide. Încearcă JPEG, PNG sau WebP."); }
        if (image.naturalWidth*image.naturalHeight>50000000) throw Error("Fotografia este prea mare. Alege o versiune mai mică.");
        photos.push({image});
      }
      compose(photos);
      photoCount=photos.length;
      $("upload").hidden=true;
      $("comanda").hidden=false;
      if (transport && config.turnstileSiteKey) {
        loadTurnstile().catch(error=>{$("order-message").textContent=error.message;});
      } else {
        $("order-fields").disabled=true;
      }
    } catch (error) {
      $("photo-message").textContent=error.message;
    } finally {
      for (const url of urls) URL.revokeObjectURL(url);
      $("photo-button").disabled=false;
      loading=false;
    }
  }

  $("photo-button").addEventListener("click",()=>$("photos").click());
  $("photos").addEventListener("change",event=>{
    const files=[...event.target.files];
    event.target.value="";
    loadPhotos(files);
  });

  function loadTurnstile() {
    if (turnstileReady) return turnstileReady;
    turnstileReady=new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async=true;
      script.onload=()=>{
        try {
          widget=window.turnstile.render("#turnstile",{
            sitekey:config.turnstileSiteKey, action:"litofan_order", theme:"dark",
            callback:value=>{challenge=value;},
            "expired-callback":()=>{challenge=""; window.turnstile.reset(widget);},
            "error-callback":()=>{challenge=""; $("order-message").textContent="Verificarea se reia automat. Încearcă din nou.";}
          });
          resolve();
        } catch {
          turnstileReady=undefined;
          reject(Error("Verificarea anti-spam nu s-a încărcat."));
        }
      };
      script.onerror=()=>{turnstileReady=undefined; reject(Error("Verificarea anti-spam nu s-a încărcat."));};
      document.head.append(script);
    });
    return turnstileReady;
  }
  $("order-form").addEventListener("input",()=>{if (!busy) pending=undefined;});
  $("order-form").addEventListener("submit",async event=>{
    event.preventDefault();
    if (busy || !transport || !photoCount) return;
    const email=$("order-email").value;
    busy=true;
    $("order-fields").disabled=true;
    try {
      if (!pending) {
        if (!challenge) {
          await loadTurnstile();
          if (!challenge) throw Error("Așteaptă verificarea și încearcă din nou.");
        }
        const artwork=await new Promise(resolve=>flat.toBlob(resolve,"image/png"));
        if (!artwork || artwork.size>3*1024*1024) throw Error("Imaginea compusă depășește limita de încărcare.");
        const token=[...crypto.getRandomValues(new Uint8Array(32))].map(byte=>byte.toString(16).padStart(2,"0")).join("");
        const request={id:crypto.randomUUID(),token,model,name:"Client",email,notes:"",
          photoCount,artworkSize:artwork.size,originals:[],challenge};
        pending={request,artwork};
      }
      $("order-message").textContent="Trimit comanda…";
      const {request,artwork}=pending;
      const result=await transport.api("reserve",request);
      if (!result.submitted) {
        await transport.upload(result.artwork,artwork,"imagine-compusa.png");
        await transport.api("finalize",{id:request.id,token:request.token});
      }
      const link=$("order-link");
      link.href="#comanda="+request.id+"."+request.token;
      link.hidden=false;
      $("order-form").hidden=true;
      $("order-message").textContent="Comandă trimisă.";
      pending=undefined;
      challenge="";
    } catch (error) {
      if ([400,410,422].includes(error.status)) {
        pending=undefined;
        challenge="";
        if (widget!==undefined) window.turnstile.reset(widget);
      }
      $("order-message").textContent=error.message;
    } finally {
      busy=false;
      $("order-fields").disabled=false;
    }
  });

  async function refreshTracking() {
    const active=tracking;
    if (!active) return;
    try {
      const result=await transport.api("track",active);
      if (active!==tracking) return;
      $("tracking-message").textContent=winterStatuses[result.status];
      $("tracking-events").replaceChildren(...result.timeline.map(entry=>{
        const el=document.createElement("li");
        el.textContent=winterStatuses[entry.status]+" · "+formatDate.format(new Date(entry.created_at));
        return el;
      }));
      if (["completed","cancelled"].includes(result.status)) clearInterval(trackerTimer);
    } catch (error) {
      if (active!==tracking) return;
      $("tracking-message").textContent=error.message;
      if (error.status===404) clearInterval(trackerTimer);
    }
  }
  function readHash() {
    clearInterval(trackerTimer);
    tracking=undefined;
    const match=/^#comanda=([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(location.hash);
    $("personalize").hidden=Boolean(match);
    $("urmarire").hidden=!match;
    if (!match || !transport) return;
    tracking={id:match[1],token:match[2]};
    $("tracking-message").textContent="Verific statusul…";
    $("tracking-events").replaceChildren();
    refreshTracking();
    trackerTimer=setInterval(()=>{if (!document.hidden) refreshTracking();},15000);
  }
  window.addEventListener("hashchange",readHash);
  readHash();
});
