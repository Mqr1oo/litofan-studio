import { createClient } from "npm:@supabase/supabase-js@2.102.0";

const oneMiB = 1024 * 1024;
const bucket = "litofan-private";
const root = Deno.env.get("SUPABASE_URL");
const origin = Deno.env.get("LITOFAN_ORIGIN");
const defaultKey = name => JSON.parse(Deno.env.get(name) || "{}").default;
const secret = defaultKey("SUPABASE_SECRET_KEYS") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const publishable = defaultKey("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY");
const clientOptions = { auth: { autoRefreshToken: false, persistSession: false } };
const privileged = createClient(root, secret, clientOptions);
const identity = createClient(root, publishable, clientOptions);
const orders = () => privileged.from("litofan_orders");
const storage = () => privileged.storage.from(bucket);
const modelPath = id => `${id}/abajur.stl.gz`;
const photoPath = id => `${id}/fotografie`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const emailFormat = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const resolutions = { draft: [712, 268], fine: [1068, 401], extra: [1394, 523] };
const photoTypes = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };

class RequestError extends Error {
  constructor(status, text) {
    super(text);
    this.status = status;
  }
}

function assert(condition, status, message) {
  if (!condition) throw new RequestError(status, message);
}

function checked(result, message = "Operațiunea nu a reușit. Încearcă din nou.") {
  if (result.error) {
    console.error("litofan datastore", result.error.code ?? result.error.name ?? "failure");
    throw new RequestError(502, message);
  }
  return result.data;
}

async function readJson(request) {
  assert(request.body, 400, "Cerere incompletă.");
  assert(Number(request.headers.get("content-length")) <= 12000, 413, "Cerere prea mare.");
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "", size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 12000) {
        await reader.cancel();
        throw new RequestError(413, "Cerere prea mare.");
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, "Cerere invalidă.");
  } finally {
    reader.releaseLock();
  }
}

async function hash(token) {
  assert(typeof token === "string" && /^[0-9a-f]{64}$/.test(token), 404, "Comanda nu a fost găsită.");
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function cleanSettings(input) {
  assert(input && has(resolutions, input.resolution), 400, "Rezoluție invalidă.");
  const { minWall, maxWall, contrast, resolution } = input;
  assert(Number.isFinite(minWall) && minWall >= 0.9 && minWall <= 1.5 &&
    Number.isFinite(maxWall) && maxWall >= 1.8 && maxWall <= 4 &&
    Number.isInteger(contrast) && contrast >= 50 && contrast <= 200, 400, "Setări de grosime sau contrast invalide.");
  return { minWall, maxWall, contrast, resolution, edition: "snowflake-1" };
}

async function authorizeOwner(request) {
  const match = /^Bearer (\S+)$/.exec(request.headers.get("authorization") || "");
  assert(match, 401, "Autentifică-te din nou.");
  const { data, error } = await identity.auth.getUser(match[1]);
  assert(!error && data.user?.email_confirmed_at && data.user.email, 401, "Autentifică-te din nou.");
  const email = data.user.email.toLowerCase();
  const allowed = checked(await privileged.from("litofan_owners").select("email").eq("email", email).maybeSingle());
  assert(allowed, 403, "Contul nu are acces la panoul de producție.");
}

async function findWithToken(body) {
  assert(typeof body.id === "string" && uuid.test(body.id), 404, "Comanda nu a fost găsită.");
  const row = checked(await orders().select("id,status,photo_type,created_at,updated_at,settings")
    .eq("id", body.id).eq("token_hash", await hash(body.token)).maybeSingle());
  assert(row, 404, "Comanda nu a fost găsită.");
  return row;
}

async function createUpload(path) {
  return checked(await storage().createSignedUploadUrl(path, { upsert: false })).signedUrl;
}

async function temporaryDownload(path, filename) {
  return checked(await storage().createSignedUrl(path, 90, filename ? { download: filename } : undefined)).signedUrl;
}

async function reserve(body) {
  const { id } = body;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  const type = body.photoType || null;
  assert(typeof id === "string" && uuid.test(id), 400, "Identificator invalid.");
  assert(name.length >= 2 && name.length <= 100 && email.length <= 254 &&
    emailFormat.test(email) && notes.length <= 1000, 400, "Verifică numele, e-mailul și detaliile.");
  assert(type === null || has(photoTypes, type), 400, "Folosește JPEG, PNG sau WebP pentru fotografia originală.");
  const state = checked(await privileged.rpc("litofan_reserve", {
    p_id: id, p_token: await hash(body.token), p_name: name, p_email: email,
    p_notes: notes, p_settings: cleanSettings(body.settings), p_photo: type
  }));
  assert(state !== "limited", 429, "S-au trimis multe cereri. Încearcă mai târziu.");
  assert(state !== "expired", 410, "Încărcarea a expirat. Începe o comandă nouă.");
  assert(state !== "invalid", 409, "Datele comenzii s-au schimbat. Începe o comandă nouă.");
  if (state !== "uploading") return { submitted: true };
  const [model, photo] = await Promise.all([createUpload(modelPath(id)), type ? createUpload(photoPath(id)) : null]);
  return { model, photo };
}

async function verifyModel(row) {
  const response = await fetch(await temporaryDownload(modelPath(row.id)));
  assert(response.ok && response.body, 409, "Modelul nu a fost încărcat complet.");
  const header = new Uint8Array(84);
  const [columns, rows] = resolutions[row.settings.resolution];
  const triangles = columns * (2 * (rows + 114) + 4);
  const expected = 84 + 50 * triangles;
  const reader = response.body.pipeThrough(new DecompressionStream("gzip")).getReader();
  let size = 0, carried = 0;
  const record = new Uint8Array(50);
  const recordView = new DataView(record.buffer);
  function verifyFacet(view, start) {
    for (let point = 0; point < 3; point++) {
      const offset = start + 12 + 12 * point;
      const x = view.getFloat32(offset, true), y = view.getFloat32(offset + 4, true);
      const z = view.getFloat32(offset + 8, true);
      assert(x * x + y * y <= 54.01 ** 2 && z >= 0 && z <= 120, 422,
        "Modelul nu are dimensiunile unui abajur Litofan Studio.");
    }
    assert(view.getUint16(start + 48, true) === 0, 422, "Înregistrare STL invalidă.");
  }
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      let offset = Math.max(0, Math.min(value.byteLength, 84 - size));
      if (size < 84) header.set(value.subarray(0, 84 - size), size);
      size += value.byteLength;
      if (size > expected) {
        await reader.cancel();
        throw new RequestError(422, "Dimensiunea modelului STL este invalidă.");
      }
      if (carried && offset < value.byteLength) {
        const length = Math.min(50 - carried, value.byteLength - offset);
        record.set(value.subarray(offset, offset + length), carried);
        offset += length;
        carried += length;
        if (carried === 50) {
          verifyFacet(recordView, 0);
          carried = 0;
        }
      }
      if (offset >= value.byteLength) continue;
      const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
      for (; offset + 50 <= value.byteLength; offset += 50) verifyFacet(view, offset);
      carried = value.byteLength - offset;
      if (carried) record.set(value.subarray(offset));
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof RequestError) throw error;
    throw new RequestError(422, "Fișierul STL încărcat nu este complet.");
  } finally {
    reader.releaseLock();
  }
  assert(size === expected && new DataView(header.buffer).getUint32(80, true) === triangles &&
    new TextDecoder().decode(header.subarray(0, 32)).startsWith("Litofan Studio LS100x4.8"),
    422, "Fișierul nu corespunde modelului configurat.");
}

async function verifyPhoto(row) {
  if (!row.photo_type) return;
  const res = await fetch(await temporaryDownload(photoPath(row.id)));
  const size = Number(res.headers.get("content-length"));
  const type = (res.headers.get("content-type") || "").split(";")[0];
  if (res.body) await res.body.cancel();
  assert(res.ok && size > 0 && size <= 12 * oneMiB && type === row.photo_type,
    422, "Fotografia originală lipsește sau nu respectă formatul ales.");
}

async function finalize(body) {
  const row = await findWithToken(body);
  if (row.status !== "uploading") return { submitted: true };
  await Promise.all([verifyModel(row), verifyPhoto(row)]);
  const state = checked(await privileged.rpc("litofan_transition", { p_id: row.id, p_status: "received" }));
  if (state === "invalid") {
    assert((await findWithToken(body)).status !== "uploading", 409, "Comanda nu a putut fi confirmată.");
  }
  return { submitted: true };
}

async function track(body) {
  const row = await findWithToken(body);
  assert(row.status !== "uploading", 404, "Comanda nu a fost trimisă încă.");
  const timeline = checked(await privileged.from("litofan_order_events").select("status,created_at")
    .eq("order_id", row.id).order("id"));
  return { status: row.status, timeline };
}

async function ownerAction(request, body) {
  await authorizeOwner(request);
  if (body.action === "orders") {
    const page = Number(body.page || 0);
    assert(Number.isInteger(page) && page >= 0 && page <= 1000, 400, "Pagină invalidă.");
    const rows = checked(await orders().select("id,customer_name,contact_email,notes,settings,photo_type,status,created_at")
      .neq("status", "uploading").order("created_at", { ascending: false }).order("id").range(page * 20, page * 20 + 20));
    return { orders: rows.slice(0, 20), more: rows.length > 20 };
  }
  assert(typeof body.id === "string" && uuid.test(body.id), 404, "Comanda nu a fost găsită.");
  const row = checked(await orders().select("id,status,photo_type").eq("id", body.id).neq("status", "uploading").maybeSingle());
  assert(row, 404, "Comanda nu a fost găsită.");

  if (body.action === "update") {
    assert(["accepted","printing","ready","completed","cancelled"].includes(body.status), 400, "Status invalid.");
    const result = checked(await privileged.rpc("litofan_transition", { p_id: row.id, p_status: body.status }));
    assert(result !== "invalid", 409, "Comanda a fost actualizată. Reîncarcă lista.");
    return { status: result };
  }
  if (body.action === "download") {
    if (body.file === "model") return { url: await temporaryDownload(modelPath(row.id)) };
    assert(body.file === "photo" && row.photo_type, 404, "Fotografia nu este disponibilă.");
    return { url: await temporaryDownload(photoPath(row.id), "fotografie" + photoTypes[row.photo_type]) };
  }
  throw new RequestError(404, "Operațiune necunoscută.");
}

Deno.serve(async request => {
  const provided = request.headers.get("origin");
  if (!origin || provided !== origin) return new Response(null, { status: 403 });
  const headers = {
    "access-control-allow-origin": origin, "vary": "Origin", "cache-control": "no-store",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "apikey, authorization, content-type",
    "x-content-type-options": "nosniff"
  };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return Response.json({ error: "Metodă invalidă." }, { status: 405, headers });
  try {
    const body = await readJson(request);
    assert(body && typeof body === "object", 400, "Cerere invalidă.");
    const output = body.action === "reserve" ? await reserve(body)
      : body.action === "finalize" ? await finalize(body)
      : body.action === "track" ? await track(body)
      : await ownerAction(request, body);
    return Response.json(output, { headers });
  } catch (error) {
    if (error instanceof RequestError) return Response.json({ error: error.message }, { status: error.status, headers });
    console.error("litofan request", error?.name ?? "failure");
    return Response.json({ error: "Serviciul este temporar indisponibil." }, { status: 500, headers });
  }
});
