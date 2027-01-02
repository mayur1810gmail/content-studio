/**
 * npm run backup — make a backup now (same as the System page button).
 * Uses the backup password saved on the System page, if any.
 */
import "../env.ts";
import { createBackup, listBackups } from "../backup.ts";

const made = await createBackup();
console.log(`Backup saved: ${made.name} (${Math.round(made.size / 1024)} KB${made.encrypted ? ", encrypted" : ""})`);
console.log(`Folder: ${(await listBackups()).folder}`);
