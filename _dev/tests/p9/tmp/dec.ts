import { writeFileSync } from "node:fs";
import { encryptFile, decryptFile } from "../../../../server/lib/zip.ts";
const d = "_dev/tests/p9/tmp/";
writeFileSync(d + "a.bin", Buffer.alloc(100000, 7));
await encryptFile(d + "a.bin", d + "a.enc", "right pass");
try { await decryptFile(d + "a.enc", d + "b.bin", "wrong pass"); } catch (e) { console.log("caught", (e as Error).message); }
await decryptFile(d + "a.enc", d + "c.bin", "right pass");
console.log("ok");
