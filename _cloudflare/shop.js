"use strict";

const artworkWidth=1602, artworkHeight=602;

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
  return Math.max(1, Math.min(4, Math.round(artworkWidth * (image.naturalHeight||image.height) / (artworkHeight * (image.naturalWidth||image.width)))));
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
  // Remove the preference from the briefly published cookie dialog.
  try {
    const key="__Host-litofan-preferences";
    if(location.protocol==="https:"&&document.cookie.split(/;s*/).includes(key+"=accepted")) {
      document.cookie=key+"=; Path=/; Secure; SameSite=Lax; Max-Age=0";
    }
  } catch {}
  const flat = $("flat-view");
  const context = flat.getContext("2d",{willReadFrequently:true});
  const canvas = $("lamp-view");
  const model = "fulg";
  const config = window.WINTER_CONFIG || {};
  const transport = createTransport(config);
  const formatDate = new Intl.DateTimeFormat("ro-RO",{dateStyle:"medium",timeStyle:"short"});
  const crop=$("crop"), cropContext=crop.getContext("2d");
  let photos=[], chosen=0, frame=0, loading=false, busy=false, pending;
  let tracking, trackerTimer, turnstileReady, challenge="", widget, notifyChallenge;
  let preview;
  try { preview=createWinterPreview(canvas); } catch { preview=null; }
  canvas.hidden=!preview;
  flat.hidden=Boolean(preview);
  $("lamp-preview").classList.toggle("fallback",!preview);
  context.fillStyle="#ddb987";
  context.fillRect(0,0,flat.width,flat.height);
  preview?.setModel(model);
  preview?.update(flat);
  const demo=$("demo-image");
  demo.decode().then(()=>{
    if(photos.length) return;
    compose([{image:demo,zoom:1,x:0,y:-1}]);
    preview?.focus(.6);
  }).catch(()=>{});

  function slotCount(art) {
    const image=art[0].image;
    const layout=art.length===1 && image.height>image.width ? "single" : "landscape";
    return winterSlotCount(layout,art);
  }
  function cover(photo,width,height) {
    const image=photo.image;
    return winterCover(width,height,image.naturalWidth||image.width,image.naturalHeight||image.height,
      photo.zoom,photo.x,photo.y);
  }
  function compose(photos) {
    context.imageSmoothingQuality="high";
    const count=slotCount(photos);
    context.fillStyle="#fff";
    context.fillRect(0,0,flat.width,flat.height);
    for (let index=0; index<count; index++) {
      const photo=photos[index % photos.length];
      const from=Math.floor(flat.width*index/count), to=Math.floor(flat.width*(index+1)/count);
      const [x,y,w,h]=cover(photo,to-from,flat.height);
      context.save();
      context.beginPath();
      context.rect(from,0,to-from,flat.height);
      context.clip();
      context.drawImage(photo.image,from+x,y,w,h);
      context.restore();
    }
    const pixels=context.getImageData(0,0,flat.width,flat.height);
    winterBlend(pixels.data,flat.width,flat.height,count);
    context.putImageData(pixels,0,0);
    preview?.update(flat);
  }

  function showCrop() {
    const photo=photos[chosen];
    if(!photo) return;
    const width=Math.round(740/slotCount(photos));
    if(crop.width!==width) crop.width=width;
    cropContext.imageSmoothingQuality="high";
    cropContext.fillStyle="#fff";
    cropContext.fillRect(0,0,crop.width,crop.height);
    cropContext.drawImage(photo.image,...cover(photo,crop.width,crop.height));
  }
  function choosePhoto(index) {
    chosen=index;
    $("zoom").value=Math.round(photos[index].zoom*100);
    Array.from($("crop-choices").children).forEach((button,i)=>button.setAttribute("aria-pressed",String(index===i)));
    showCrop();
    preview?.focus((index+.5)/slotCount(photos));
  }
  function redrawCrop() {
    pending=undefined;
    if(!frame) frame=requestAnimationFrame(()=>{
      frame=0;
      showCrop();
      compose(photos);
    });
  }
  function moveCrop(dx,dy) {
    const photo=photos[chosen];
    if(!photo||busy) return;
    const [,,width,height]=cover(photo,crop.width,crop.height);
    if(width>crop.width) photo.x=Math.max(-1,Math.min(1,photo.x+2*dx/(width-crop.width)));
    if(height>crop.height) photo.y=Math.max(-1,Math.min(1,photo.y+2*dy/(height-crop.height)));
    redrawCrop();
  }
  let drag;
  crop.addEventListener("pointerdown",event=>{
    if(event.button!==0||busy) return;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY};
    crop.setPointerCapture(event.pointerId);
  });
  crop.addEventListener("pointermove",event=>{
    if(event.pointerId!==drag?.id) return;
    moveCrop((event.clientX-drag.x)*crop.width/crop.clientWidth,(event.clientY-drag.y)*crop.height/crop.clientHeight);
    drag.x=event.clientX;
    drag.y=event.clientY;
  });
  crop.addEventListener("lostpointercapture",()=>{drag=undefined;});
  crop.addEventListener("keydown",event=>{
    const moves={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]};
    if(!Object.hasOwn(moves,event.key)) return;
    event.preventDefault();
    moveCrop(...moves[event.key]);
  });
  $("zoom").addEventListener("input",()=>{
    if(!photos[chosen]||busy) return;
    photos[chosen].zoom=Number($("zoom").value)/100;
    redrawCrop();
  });

  async function loadPhotos(files) {
    if (!files.length || loading || busy) return;
    if (files.length>4) {
      $(photos.length?"order-message":"photo-message").textContent="Alege cel mult patru fotografii.";
      return;
    }
    loading=true;
    $("photo-button").disabled=true;
    $("photo-message").textContent="";
    $("replace-photos").disabled=true;
    $("order-fields").disabled=true;
    const urls=[];
    const selected=[];
    try {
      for (const file of files) {
        if (file.size>12*1024*1024 || (file.type && !file.type.startsWith("image/"))) throw Error("Alege o fotografie de cel mult 12 MB.");
        const image=new Image(), url=URL.createObjectURL(file);
        urls.push(url);
        image.src=url;
        try { await image.decode(); } catch { throw Error("Fotografia nu s-a putut deschide. Încearcă JPEG, PNG sau WebP."); }
        if (image.naturalWidth*image.naturalHeight>50000000) throw Error("Fotografia este prea mare. Alege o versiune mai mică.");
        const surface=document.createElement("canvas");
        const scale=Math.min(1,3200/Math.max(image.naturalWidth,image.naturalHeight));
        surface.width=Math.max(1,Math.round(image.naturalWidth*scale));
        surface.height=Math.max(1,Math.round(image.naturalHeight*scale));
        const photoContext=surface.getContext("2d",{alpha:false});
        photoContext.fillStyle="#fff";
        photoContext.fillRect(0,0,surface.width,surface.height);
        photoContext.imageSmoothingQuality="high";
        photoContext.drawImage(image,0,0,surface.width,surface.height);
        selected.push({image:surface,zoom:1,x:0,y:0});
      }
      photos=selected;
      pending=undefined;
      $("photo-permission").checked=false;
      $("order-message").textContent="";
      compose(photos);
      $("crop-choices").replaceChildren(...photos.map((_,index)=>{
        const button=document.createElement("button");
        button.type="button";
        button.className="secondary";
        button.textContent=String(index+1);
        button.setAttribute("aria-label","Fotografia "+(index+1));
        button.addEventListener("click",()=>choosePhoto(index));
        return button;
      }));
      $("crop-choices").hidden=photos.length===1;
      $("photo-adjustment").hidden=false;
      choosePhoto(0);
      $("upload").hidden=true;
      $("comanda").hidden=false;

    } catch (error) {
      $("photo-message").textContent=error.message;
      if (photos.length) $("order-message").textContent=error.message;
    } finally {
      for (const url of urls) URL.revokeObjectURL(url);
      $("photo-button").disabled=false;
      $("replace-photos").disabled=false;
      $("order-fields").disabled=!transport||!config.turnstileSiteKey;
      loading=false;
    }
  }

  for (const id of ["photo-button","replace-photos"]) $(id).addEventListener("click",()=>$("photos").click());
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
            appearance:"interaction-only", execution:"execute",
            callback:value=>{challenge=value; notifyChallenge?.();},
            "expired-callback":()=>{challenge=""; window.turnstile.reset(widget);},
            "error-callback":()=>{challenge=""; return true;}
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
  async function waitForChallenge() {
    await loadTurnstile();
    if (challenge) return;
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        notifyChallenge=undefined;
        window.turnstile.reset(widget);
        reject(Error("Verificarea a expirat. Încearcă din nou."));
      },40000);
      notifyChallenge=()=>{
        clearTimeout(timer);
        notifyChallenge=undefined;
        resolve();
      };
      try { window.turnstile.execute("#turnstile"); }
      catch (error) {
        clearTimeout(timer);
        notifyChallenge=undefined;
        reject(error);
      }
    });
  }

  function beginPhase(label, determinate=false) {
    const start=performance.now();
    const meter=$("order-meter");
    $("order-progress").hidden=false;
    $("order-phase").textContent=label;
    $("order-message").textContent=label;
    $("order-message").classList.add("sr-only");
    $("order-percent").textContent="";
    $("order-remaining").textContent="";
    if(determinate) meter.value=0;
    else meter.removeAttribute("value");
    return (done,total=100)=>{
      if(total<=0) return;
      const fraction=Math.min(1,Math.max(0,done/total));
      const elapsed=(performance.now()-start)/1000;
      const seconds=fraction>0?elapsed*(1-fraction)/fraction:Infinity;
      const number=Math.floor(fraction*100);
      meter.value=number;
      $("order-percent").textContent=number+"%";
      $("order-remaining").textContent=elapsed>1.2&&fraction>.05&&fraction<.95&&seconds<180
        ? (seconds<5?"Mai sunt câteva secunde":"Aproximativ "+Math.max(5,Math.round(seconds/5)*5)+" secunde") : "";
    };
  }
  function finishPhase() {
    $("order-progress").hidden=true;
    $("order-message").classList.remove("sr-only");
  }

  $("order-form").addEventListener("input",()=>{if (!busy) pending=undefined;});
  $("order-form").addEventListener("submit",async event=>{
    event.preventDefault();
    if (busy || loading || !transport || !photos.length) return;
    const email=$("order-email").value;
    busy=true;
    const submit=event.currentTarget.querySelector('button[type="submit"]');
    submit.disabled=true;
    $("order-email").readOnly=true;
    $("photo-adjustment").inert=true;
    $("replace-photos").disabled=true;
    try {
      if (!pending) {
        if(frame) {
          cancelAnimationFrame(frame);
          frame=0;
          compose(photos);
        }
        const report=beginPhase("Generez modelul pe dispozitivul tău",true);
        const data=context.getImageData(0,0,flat.width,flat.height);
        const artwork=await exchangeMesh({pixels:data.data.buffer,width:data.width,height:data.height},
          percent=>report(percent));
        if (!challenge) {
          beginPhase("Verific trimiterea");
          await waitForChallenge();
        }
        const token=[...crypto.getRandomValues(new Uint8Array(32))].map(byte=>byte.toString(16).padStart(2,"0")).join("");
        const request={id:crypto.randomUUID(),token,model,name:"Client",email,notes:"",
          photoCount:photos.length,artworkSize:artwork.size,
          originals:[],format:"stl_gzip",challenge};
        pending={request,artwork};
      }
      beginPhase("Pregătesc încărcarea");
      const {request,artwork}=pending;
      const result=await transport.api("reserve",request);
      if (!result.submitted) {
        await transport.upload(result.artwork,artwork,"abajur.stl.gz",beginPhase("Încarc modelul 3D",true));
        beginPhase("Confirm primirea comenzii");
        await transport.api("finalize",{id:request.id,token:request.token});
      }
      const link=$("order-link");
      link.href="#comanda="+request.id+"."+request.token;
      finishPhase();
      $("receipt-code").textContent="LTF-"+request.id.slice(0,8).toUpperCase();
      $("order-receipt").hidden=false;
      $("receipt-title").focus();
      $("order-form").hidden=true;
      $("photo-adjustment").hidden=true;
      $("order-message").textContent="";
      pending=undefined;
      challenge="";
    } catch (error) {
      if ([400,410,422].includes(error.status)) {
        pending=undefined;
        challenge="";
        if (widget!==undefined) window.turnstile.reset(widget);
      }
      finishPhase();
      $("order-message").textContent=error.message;
    } finally {
      busy=false;
      submit.disabled=false;
      $("order-email").readOnly=false;
      $("photo-adjustment").inert=false;
      $("replace-photos").disabled=false;
    }
  });

  async function refreshTracking() {
    const active=tracking;
    if (!active) return;
    try {
      const result=await transport.api("track",active);
      if (active!==tracking) return;
      $("tracking-message").textContent=winterStatuses[result.status];
      const estimate=$("tracking-estimate");
      estimate.hidden=!result.estimatedDate || ["completed","cancelled","ready"].includes(result.status);
      if(!estimate.hidden) {
        const day=new Intl.DateTimeFormat("ro-RO",{dateStyle:"long",timeZone:"UTC"});
        estimate.textContent="Termen estimat de pregătire · "+day.format(new Date(result.estimatedDate+"T12:00:00Z"));
      }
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
    $("tracking-estimate").hidden=true;
    $("tracking-events").replaceChildren();
    refreshTracking();
    trackerTimer=setInterval(()=>{if (!document.hidden) refreshTracking();},15000);
  }
  window.addEventListener("hashchange",readHash);
  readHash();
});
