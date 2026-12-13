// Usage: pnpm --filter @chhaano/api storage:check
// Round trip against Cloudinary: upload a tiny private file, read it back
// through a signed link, then delete it. Leaves nothing behind.
import { env } from "../env.js";
import { storage } from "../lib/storage.js";

const sample = Buffer.from("phone_number,first_name\n+910000000000,Storage Check\n");

if (!storage.isConfigured()) {
  console.error("FAILED: set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in apps/api/.env");
  process.exit(1);
}

let key: string | undefined;
try {
  const obj = await storage.put(sample, { area: "documents", fileName: "storage-check.csv" });
  key = obj.key;
  console.log(`uploaded  ${obj.key} (${obj.bytes} bytes, ${obj.access})`);

  const { url } = storage.signedUrl(obj, 60);
  const res = await fetch(url);
  const body = Buffer.from(await res.arrayBuffer());
  if (!res.ok || !body.equals(sample)) throw new Error(`signed download returned ${res.status}, ${body.length} bytes`);
  console.log("download  signed link works, content matches");

  const removed = await storage.remove(obj);
  key = undefined;
  console.log(`deleted   ${removed ? "yes" : "no (check the Media Library)"}`);
  console.log(`OK cloud "${env.CLOUDINARY_CLOUD_NAME}", folder "${env.CLOUDINARY_FOLDER}/"`);
} catch (err) {
  console.error("FAILED:", err instanceof Error ? err.message : err);
  if (key) await storage.remove({ key, resourceType: "raw" }).catch(() => undefined);
  process.exitCode = 1;
}
