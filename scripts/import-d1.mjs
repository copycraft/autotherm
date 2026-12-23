/**
 * One-off: copies the old Cloudflare D1 database into the Threedify server.
 *
 *   npm run import:d1 -- http://192.168.2.X:3000
 *
 * Needs a signed-in wrangler (npx wrangler login) and the new server's
 * ADMIN_PASSWORD (asked for, or taken from the environment). Run it before the
 * domains move. An admin password stored in the old database is copied too and
 * then takes precedence over ADMIN_PASSWORD.
 */
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline";

const target = (process.argv[2] || "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(target)) {
  console.error("Usage: npm run import:d1 -- http://192.168.2.X:3000");
  process.exit(1);
}

function table(name) {
  const out = execFileSync(
    "npx",
    ["-y", "wrangler@4", "d1", "execute", "autotherm-db", "--remote", "--json", "--command", `"SELECT * FROM ${name}"`],
    { encoding: "utf8", shell: true, maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] },
  );
  return JSON.parse(out.slice(out.indexOf("[")))[0].results;
}

async function password() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  const prompt = "Admin password of the new server: ";
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl._writeToOutput = (s) => rl.output.write(s.includes(prompt) ? prompt : "*");
  const answer = await new Promise((resolve) => rl.question(prompt, resolve));
  rl.close();
  console.log();
  return answer;
}

const data = {};
for (const name of ["settings", "posts", "leads", "submissions"]) {
  data[name] = table(name);
  console.log(`${name}: ${data[name].length} rows read from Cloudflare`);
}

const res = await fetch(`${target}/api/admin/import`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    authorization: `Basic ${Buffer.from(`admin:${await password()}`, "latin1").toString("base64")}`,
  },
  body: JSON.stringify(data),
});
if (!res.ok) {
  console.error("Import failed:", res.status, await res.text());
  process.exit(1);
}
console.log("Imported:", (await res.json()).imported);
