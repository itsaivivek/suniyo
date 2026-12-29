// Runs the server and opens it to the internet through a free Cloudflare tunnel, so any phone can reach it.
// The address is new each time this starts. For daily use put the server on a host with a fixed address.
import { spawn } from "node:child_process";

const running = new Set();
let ending = false;
const end = (code = 0) => { ending = true; for (const c of running) c.kill("SIGTERM"); setTimeout(() => process.exit(code), 3000).unref(); };
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => end());
const start = (command, args, options) => { const c = spawn(command, args, options); running.add(c); c.on("exit", () => running.delete(c)); return c; };

function openTunnel() {
  return new Promise((done, fail) => {
    const tunnel = start("cloudflared", ["tunnel", "--no-autoupdate", "--url", "http://localhost:4000"], { stdio: ["ignore", "ignore", "pipe"] });
    let log = "";
    tunnel.on("error", () => fail(new Error("cloudflared is not installed: brew install cloudflared")));
    tunnel.on("exit", () => fail(new Error("the tunnel closed")));
    tunnel.stderr.on("data", (d) => { log = (log + d).slice(-4000); const url = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(log)?.[0]; if (url) done({ tunnel, url }); });
  });
}
// A new address takes up to a few minutes to appear in DNS. Ask a public DNS directly, so this computer does not remember a "no".
async function tellWhenReady(url) {
  for (let i = 0; i < 90 && !ending; i++) {
    await new Promise((r) => setTimeout(r, 10_000));
    const answer = await fetch(`https://cloudflare-dns.com/dns-query?name=${new URL(url).host}&type=A`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) }).then((r) => r.json()).catch(() => null);
    if (answer?.Status === 0 && answer.Answer?.length) return console.log(`\nReady: ${url} now opens on any phone. App download: ${url}/get\n`);
  }
  if (!ending) console.log(`\n${url} is still not reachable. Stop with Ctrl+C and start again for another address.\n`);
}

try {
  const { tunnel, url } = await openTunnel();
  tunnel.on("exit", () => { if (!ending) { console.error("The tunnel closed. Start again."); end(1); } });
  // If the server stops, start it again and keep the tunnel: the address stays the same.
  const serve = () => start(process.execPath, ["--env-file-if-exists=.env", "src/main.ts"], { cwd: new URL("../server/", import.meta.url), stdio: "inherit", env: { ...process.env, PUBLIC_URL: url } })
    .on("exit", () => { if (!ending) { console.log("The server stopped, starting it again"); setTimeout(serve, 2000); } });
  serve();
  console.log(`\nPublic address: ${url}  (opens after about 5 minutes)\n`);
  await tellWhenReady(url);
} catch (e) { console.error(e.message); end(1); }
