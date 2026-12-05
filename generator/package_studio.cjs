const fs = require("node:fs");
const { join } = require("node:path");

const root = join(__dirname, "..");
const input = filename => fs.readFileSync(join(__dirname, filename), "utf8");
function part(filename, id) {
  const file = join(root, "outputs", filename);
  if (fs.existsSync(file)) return fs.readFileSync(file).toString("base64");
  const demo = fs.readFileSync(join(root, "index.html"), "utf8");
  const payload = demo.match(new RegExp(`id="${id}-stl" type="text/plain">([A-Za-z0-9+/=]+)</script>`));
  if (!payload) throw new Error(`Missing model ${filename}.`);
  return payload[1];
}
const assets = [
  ["/* STUDIO_CSS */", input("lithophane.css")],
  ["/* THREAD_PROFILE */", input("thread-profile.js")],
  ["/* STL_WORKER */", input("stl-worker.js")],
  ["/* VIEWER_JS */", input("viewer.js")],
  ["/* STUDIO_JS */", input("studio.js")],
  ["BASE_PAYLOAD", part("baza-64mm.stl", "base")],
  ["CAP_PAYLOAD", part("capac-superior.stl", "cap")],
];
let html = input("lithophane.html");
for (const [token, content] of assets) html = html.replace(token, () => content);
if (process.argv.includes("--shop")) {
  const config = {
    url: process.env.LITOFAN_SUPABASE_URL || "",
    publishableKey: process.env.LITOFAN_SUPABASE_PUBLISHABLE_KEY || ""
  };
  if (config.publishableKey && !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(config.publishableKey)) {
    throw new Error("Use a Supabase publishable key.");
  }
  const metadata = '<meta name="referrer" content="no-referrer">';
  html = html.replace("</head>", () => `${metadata}<style>${input("shop/portal.css")}</style></head>`);
  html = html.replace("</main>", () => `${input("shop/portal-fragment.html")}\n</main>`);
  const scripts = `<script>window.LITOFAN_SHOP=${JSON.stringify(config).replaceAll("<", "\\u003c")};</script>
<script>${input("shop/portal.js")}</script>`;
  html = html.replace("</body>", () => `${scripts}\n</body>`);
}
process.stdout.write(html);
