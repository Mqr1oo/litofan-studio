"use strict";

function createTransport(config) {
  if (!config?.supabaseUrl || !config?.publishableKey) return null;
  const endpoint = new URL(config.supabaseUrl);
  if (endpoint.protocol !== "https:" || !/^[a-z0-9]+\.supabase\.co$/.test(endpoint.hostname) ||
      !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(config.publishableKey)) throw Error("Configurația Supabase este invalidă.");
  async function json(path, data, jwt = "", method = "POST") {
    const headers = { apikey: config.publishableKey };
    const hasBody = method === "POST" || method === "PUT";
    if (hasBody) headers["Content-Type"] = "application/json";
    if (jwt) headers.Authorization = "Bearer " + jwt;
    const reply = await fetch(new URL(path, endpoint), {
      method, headers, body: hasBody ? JSON.stringify(data || {}) : undefined,
      cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer"
    });
    const body = await reply.json().catch(() => ({}));
    if (!reply.ok) {
      const messages = {
        invalid_credentials:"Verifică e-mailul și parola.",
        mfa_verification_failed:"Codul nu corespunde. Încearcă următorul cod din aplicație.",
        mfa_challenge_expired:"Codul a expirat. Încearcă din nou.",
        mfa_factor_name_conflict:"O configurare anterioară a rămas deschisă. Reîncarcă atelierul și încearcă din nou."
      };
      const error = Error(messages[body.error_code] || body.error_description || body.message || body.msg || body.error || "Serviciul este temporar indisponibil.");
      error.status = reply.status;
      throw error;
    }
    return body;
  }
  function storage(value) {
    const url = new URL(value);
    if (url.origin !== endpoint.origin || !url.pathname.startsWith("/storage/v1/object/")) throw Error("Adresă de fișier invalidă.");
    return url.href;
  }
  async function upload(value, blob, name) {
    const form = new FormData();
    form.append("cacheControl", "0");
    form.append("", blob, name);
    const reply = await fetch(storage(value), {
      method: "PUT", headers: { apikey: config.publishableKey, "x-upsert": "false" }, body: form,
      credentials: "omit", redirect: "error", referrerPolicy: "no-referrer"
    });
    if (!reply.ok) {
      const body = await reply.json().catch(() => ({}));
      if (reply.status === 409 || (reply.status === 400 && (body.statusCode === "409" || body.error === "Duplicate"))) return;
      throw Error("Încărcarea a fost întreruptă. Poți relua trimiterea.");
    }
  }
  async function download(value) {
    const reply = await fetch(storage(value), {
      cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer"
    });
    if (!reply.ok) throw Error("Fișierul nu este disponibil momentan.");
    return reply;
  }
  return {
    upload, storage, download,
    api: (action, data, jwt) => json("/functions/v1/litofan-winter-orders", { action, ...data }, jwt),
    auth: (path, data, jwt, method) => json("/auth/v1/" + path, data, jwt, method)
  };
}

function exchangeMesh(input,progress=()=>{}) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker("mesh-transfer.js");
    const fail=message=>{worker.terminate();reject(Error(message));};
    worker.onmessage=({data})=>{
      if(data.error) return fail(data.error);
      if(!data.file&&!data.image) return progress(data.progress);
      worker.terminate();
      resolve(data.file||data.image);
    };
    worker.onerror=()=>fail("Modelul STL nu s-a putut pregăti. Încearcă din nou.");
    try {worker.postMessage(input,input.pixels?[input.pixels]:[]);}
    catch(error) {fail(error.message);}
  });
}
