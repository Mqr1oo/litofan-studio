"use strict";

const winterImageTypes = ["image/jpeg", "image/png", "image/webp"];
const winterStatuses = Object.freeze({
  received: "Primită", accepted: "Confirmată", printing: "În imprimare",
  ready: "Gata", completed: "Finalizată", cancelled: "Anulată"
});

function winterCover(width, height, imageWidth, imageHeight, zoom, x, y) {
  const scale = Math.max(width / imageWidth, height / imageHeight) * zoom;
  const w = imageWidth * scale, h = imageHeight * scale;
  return [(width - w) * (1 - x) / 2, (height - h) * (1 - y) / 2, w, h];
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
  const context = flat.getContext("2d", { willReadFrequently: true });
  const crop = $("crop"), cropContext = crop.getContext("2d");
  const photos = [];
  let choice, frame = 0, mode = "lamp", busy = false, loading = false, pending;
  let tracking, trackerTimer, turnstileReady, challenge = "", widget;
  const formatDate = new Intl.DateTimeFormat("ro-RO", { dateStyle: "medium", timeStyle: "short" });
  const selectedModel = () => document.querySelector("input[name=model]:checked").value;
  const config = window.WINTER_CONFIG || {};
  const transport = createTransport(config);
  let preview;
  try { preview = createWinterPreview($("lamp-view")); }
  catch (error) { console.warn("Previzualizarea 3D nu este disponibilă.", error.name); }
  const requestedModel = new URLSearchParams(location.search).get("model");
  if (Object.hasOwn(winterLooks, requestedModel)) document.querySelector('input[value="' + requestedModel + '"]').checked = true;
  preview?.setModel(selectedModel());

  function syncView() {
    const lamp = mode === "lamp" && preview;
    $("lamp-view").hidden = !lamp;
    flat.hidden = Boolean(lamp);
    $("preview-hint").textContent = lamp ? "Trage pentru rotire" : "Vedere desfășurată";
    document.querySelectorAll("[data-view]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.view === (lamp ? "lamp" : "flat")));
    });
  }

  function compose() {
    if (!photos.length) {
      winterDemo(flat);
    } else {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, flat.width, flat.height);
      photos.forEach((photo, index) => {
        const from = Math.floor(flat.width*index/photos.length), to = Math.floor(flat.width*(index+1)/photos.length);
        const [x,y,w,h] = winterCover(to-from,flat.height,photo.image.naturalWidth,photo.image.naturalHeight,
          photo.zoom,photo.x,photo.y);
        context.save();
        context.beginPath(); context.rect(from,0,to-from,flat.height); context.clip();
        context.drawImage(photo.image,from+x,y,w,h);
        context.restore();
      });
    }
    const data = context.getImageData(0,0,flat.width,flat.height);
    winterBlend(data.data,flat.width,flat.height,Math.max(1,photos.length));
    context.putImageData(data,0,0);
  }

  function showCrop() {
    if (!choice) return;
    crop.width = Math.round(390 / photos.length);
    crop.height = 146;
    const [x,y,w,h] = winterCover(crop.width,crop.height,choice.image.naturalWidth,choice.image.naturalHeight,
      choice.zoom,choice.x,choice.y);
    cropContext.fillStyle = "#fff";
    cropContext.fillRect(0,0,crop.width,crop.height);
    cropContext.drawImage(choice.image,x,y,w,h);
  }

  function render() {
    frame=0; compose(); showCrop(); preview?.update(flat); syncView();
    $("preview-label").textContent = photos.length ? winterLooks[selectedModel()].name + " · Previzualizare" : "Exemplu de personalizare";
    $("continue").disabled = !photos.length || loading || busy;
    $("photo-button").disabled = photos.length >= 4 || loading;
    if (!$("comanda").hidden && !busy) showOrderSummary();
  }

  function refresh() { if (!frame) frame=requestAnimationFrame(render); }
  const invalidate = () => { if (!busy) { pending=undefined; refresh(); } };
  function select(photo) {
    choice=photo;
    $("crop-controls").hidden=!photo;
    if (photo) {
      $("zoom").value = String(Math.round(photo.zoom*100));
      $("zoom-value").value = $("zoom").value + "%";
      preview?.focus((photos.indexOf(photo)+.5)/photos.length);
    }
    drawPhotoList();
    refresh();
  }

  function makeButton(text, title, action) {
    const button=document.createElement("button");
    button.type="button"; button.textContent=text; button.setAttribute("aria-label",title);
    button.addEventListener("click",action);
    return button;
  }
  function drawPhotoList() {
    const rows = photos.map((photo,index) => {
      const li=document.createElement("li"), image=document.createElement("img"), name=document.createElement("span");
      image.src=photo.url; image.alt="";
      name.textContent=photo.file.name;
      const button=makeButton("", "Ajustează fotografia "+(index+1), () => select(photo));
      button.className="choice"; button.setAttribute("aria-pressed",String(choice===photo)); button.append(image,name);
      function move(delta) {
        const destination=index+delta;
        [photos[index],photos[destination]]=[photos[destination],photos[index]];
        select(photo); invalidate();
      }
      const left=makeButton("←","Mută fotografia "+(index+1)+" la stânga",()=>move(-1));
      const right=makeButton("→","Mută fotografia "+(index+1)+" la dreapta",()=>move(1));
      left.disabled=index===0; right.disabled=index===photos.length-1;
      const remove=makeButton("×","Elimină fotografia "+(index+1),()=>{
        photos.splice(index,1); URL.revokeObjectURL(photo.url);
        select(choice===photo ? photos[Math.min(index,photos.length-1)] : choice); invalidate();
      });
      li.append(button,left,right,remove); return li;
    });
    $("photo-list").replaceChildren(...rows);
  }

  async function addFiles(files) {
    if (loading) return;
    loading=true; refresh();
    const warnings=[];
    try {
      if (photos.length+files.length>4) warnings.push("Poți folosi până la patru fotografii.");
      for (const file of [...files].slice(0,4-photos.length)) {
        if (!winterImageTypes.includes(file.type) || file.size>12*1024*1024) {
          warnings.push("Alege JPEG, PNG sau WebP, până la 12 MB per poză.");
          continue;
        }
        const url=URL.createObjectURL(file), image=new Image();
        try {
          image.src=url; await image.decode();
          if (image.naturalWidth*image.naturalHeight>50000000) throw Error("Image dimensions");
          photos.push({file,image,url,zoom:1,x:0,y:0});
        } catch { URL.revokeObjectURL(url); warnings.push("O fotografie nu s-a putut deschide."); }
      }
      select(choice || photos[0]); invalidate();
    } finally {
      loading=false; refresh();
      $("photo-message").textContent=[...new Set(warnings)].join(" ");
    }
  }
  $("photo-button").addEventListener("click",()=> $("photos").click());
  $("photos").addEventListener("change",event=>{
    const files=[...event.target.files]; event.target.value=""; addFiles(files);
  });
  $("photo-button").addEventListener("dragover",event=>{event.preventDefault(); $("photo-button").classList.add("drag");});
  $("photo-button").addEventListener("dragleave",()=> $("photo-button").classList.remove("drag"));
  $("photo-button").addEventListener("drop",event=>{
    event.preventDefault(); $("photo-button").classList.remove("drag"); addFiles(event.dataTransfer.files);
  });
  document.querySelectorAll("input[name=model]").forEach(input=>input.addEventListener("change",()=>{
    preview?.setModel(selectedModel()); invalidate();
  }));
  document.querySelectorAll("[data-view]").forEach(button=>button.addEventListener("click",()=>{
    mode=button.dataset.view; syncView();
  }));
  if (!preview) document.querySelector('[data-view="lamp"]').disabled=true;

  $("zoom").addEventListener("input",()=>{
    choice.zoom=Number($("zoom").value)/100; $("zoom-value").value=$("zoom").value+"%"; invalidate();
  });
  function moveCrop(dx,dy) {
    if (!choice) return;
    const [,,width,height]=winterCover(crop.width,crop.height,choice.image.naturalWidth,choice.image.naturalHeight,choice.zoom,choice.x,choice.y);
    if (width-crop.width>.01) choice.x=Math.max(-1,Math.min(1,choice.x+2*dx/(width-crop.width)));
    if (height-crop.height>.01) choice.y=Math.max(-1,Math.min(1,choice.y+2*dy/(height-crop.height)));
    invalidate();
  }
  let drag;
  crop.addEventListener("pointerdown",event=>{
    if (event.button!==0 || !choice) return;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY}; crop.setPointerCapture(event.pointerId);
  });
  crop.addEventListener("pointermove",event=>{
    if (event.pointerId!==drag?.id) return;
    moveCrop((event.clientX-drag.x)*crop.width/crop.clientWidth,(event.clientY-drag.y)*crop.height/crop.clientHeight);
    drag.x=event.clientX; drag.y=event.clientY;
  });
  crop.addEventListener("lostpointercapture",()=>{drag=undefined;});
  crop.addEventListener("keydown",event=>{
    const step={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]};
    if (Object.hasOwn(step,event.key)) {event.preventDefault(); moveCrop(...step[event.key]);}
  });

  function showOrderSummary() {
    $("order-selection").textContent=winterLooks[selectedModel()].name+" · "+photos.length+" "+(photos.length===1?"fotografie":"fotografii");
  }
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
  $("continue").addEventListener("click",()=>{
    if (!photos.length) return;
    $("comanda").hidden=false;
    showOrderSummary();
    $("comanda").scrollIntoView({block:"start"});
    if (!transport || !config.turnstileSiteKey) {
      $("order-fields").disabled=true;
      $("order-message").textContent="Previzualizare. Comenzile se deschid după activarea magazinului.";
    } else loadTurnstile().catch(error=>{$("order-message").textContent=error.message;});
  });
  $("order-form").addEventListener("input",()=>{if (!busy) pending=undefined;});

  function trackLink(id,token) {
    const link=new URL(location.pathname,location.origin);
    link.hash=`comanda=${id}.${token}`;
    return link.href;
  }
  $("order-form").addEventListener("submit",async event=>{
    event.preventDefault();
    if (busy || !transport || !photos.length) return;
    const values=new FormData(event.currentTarget);
    busy=true; $("order-fields").disabled=true; document.querySelector(".editor").inert=true; refresh();
    try {
      if (!pending) {
        if (!challenge) throw Error("Așteaptă verificarea anti-spam și încearcă din nou.");
        const originals=values.has("originals") ? photos.map(p=>p.file) : [];
        if (originals.reduce((sum,file)=>sum+file.size,0)>24*1024*1024) throw Error("Fotografiile originale pot avea cel mult 24 MB împreună.");
        compose();
        const artwork=await new Promise(resolve=>flat.toBlob(resolve,"image/png"));
        if (!artwork || artwork.size>3*1024*1024) throw Error("Imaginea compusă depășește limita de încărcare.");
        const token=[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,"0")).join("");
        const request={id:crypto.randomUUID(),token,model:selectedModel(),name:String(values.get("name")),
          email:String(values.get("email")),notes:String(values.get("notes")),photoCount:photos.length,
          artworkSize:artwork.size,originals:originals.map(file=>({type:file.type,size:file.size})),challenge};
        pending={request,artwork,originals};
      }
      $("order-message").textContent="Trimit imaginea către atelier…";
      const {request,artwork,originals}=pending;
      const result=await transport.api("reserve",request);
      if (!result.submitted) {
        await transport.upload(result.artwork,artwork,"imagine-compusa.png");
        for (let i=0;i<originals.length;i++) await transport.upload(result.originals[i],originals[i],"original-"+(i+1));
        await transport.api("finalize",{id:request.id,token:request.token});
      }
      const link=trackLink(request.id,request.token);
      $("order-link").href=link;
      $("tracking-form").elements.link.value=link;
      $("order-result").hidden=false;
      $("order-message").textContent="Comandă primită · "+request.id.slice(0,8).toUpperCase()+". Salvează linkul privat.";
      event.target.reset(); pending=undefined; challenge="";
      window.turnstile.reset(widget);
    } catch (error) {
      if ([400,410,422].includes(error.status)) {pending=undefined; challenge=""; if (widget!==undefined) window.turnstile.reset(widget);}
      $("order-message").textContent=error.message;
    } finally {busy=false; $("order-fields").disabled=false; document.querySelector(".editor").inert=false; refresh();}
  });
  $("copy-link").addEventListener("click",async ()=>{
    try {await navigator.clipboard.writeText($("order-link").href); $("order-message").textContent="Linkul privat a fost copiat.";}
    catch {$("tracking-form").elements.link.select();}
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
  function startTracking(value) {
    clearInterval(trackerTimer); tracking=undefined; $("tracking-events").replaceChildren();
    if (!transport) { $("tracking-message").textContent="Urmărirea devine disponibilă când se deschide magazinul."; return; }
    let url;
    try { url=new URL(value); } catch { url=null; }
    const match=url && url.origin===location.origin && url.pathname===location.pathname &&
      /^#comanda=([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(url.hash);
    if (!match) { $("tracking-message").textContent="Linkul privat de urmărire este invalid."; return; }
    tracking={id:match[1],token:match[2]};
    $("tracking-form").elements.link.value=url.href;
    $("tracking-message").textContent="Verific statusul…";
    refreshTracking();
    trackerTimer=setInterval(()=>{if (!document.hidden) refreshTracking();},15000);
  }
  $("tracking-form").addEventListener("submit",event=>{event.preventDefault(); startTracking(event.target.elements.link.value);});
  function readHash() { if (location.hash.startsWith("#comanda=")) { startTracking(location.href); $("urmarire").scrollIntoView(); } }
  window.addEventListener("hashchange",readHash);
  readHash(); render();
});

