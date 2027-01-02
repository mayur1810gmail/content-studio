import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import { promisify } from "node:util";
import { crc32, deflateRaw, inflateRaw } from "node:zlib";
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";
import { Transform } from "node:stream";

/**
 * A small ZIP writer/reader (no extra packages) and whole-file encryption
 * for backups. Files are added one at a time, so memory use stays at one
 * file. Already-compressed media is stored, everything else deflated.
 */

const deflate = promisify(deflateRaw);
const inflate = promisify(inflateRaw);
const STORE_EXT = /\.(mp4|mov|webm|mkv|mp3|m4a|aac|ogg|opus|wav|jpg|jpeg|png|webp|gif|zip|gz)$/i;
const LIMIT = 0xfffffff0; // no ZIP64: 4 GB per file and in all

type Central = {
  name: Buffer;
  crc: number;
  size: number;
  packed: number;
  method: number;
  offset: number;
  time: number;
};

function dosTime(d = new Date()) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return (date << 16) | time;
}

export class ZipWriter {
  private entries: Central[] = [];
  private offset = 0;
  private constructor(private fd: Awaited<ReturnType<typeof open>>) {}

  static async create(file: string) {
    await mkdir(dirname(file), { recursive: true });
    return new ZipWriter(await open(file, "w"));
  }

  async add(name: string, data: Buffer) {
    const store = STORE_EXT.test(name) || data.length < 64;
    const body = store ? data : await deflate(data, { level: 6 });
    const method = store ? 0 : 8;
    const n = Buffer.from(name.replace(/\\/g, "/"), "utf8");
    if (this.offset + body.length + 100 > LIMIT)
      throw new Error("The backup would be over 4 GB. Remove big videos first.");
    const time = dosTime();
    const crc = crc32(data) >>> 0;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x0800, 6); // utf-8 names
    h.writeUInt16LE(method, 8);
    h.writeUInt32LE(time >>> 0, 10);
    h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(body.length, 18);
    h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(n.length, 26);
    h.writeUInt16LE(0, 28);
    await this.fd.write(Buffer.concat([h, n]));
    await this.fd.write(body);
    this.entries.push({ name: n, crc, size: data.length, packed: body.length, method, offset: this.offset, time });
    this.offset += h.length + n.length + body.length;
  }

  async addFile(name: string, path: string) {
    await this.add(name, await readFile(path));
  }

  async close() {
    const parts: Buffer[] = [];
    for (const e of this.entries) {
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0);
      c.writeUInt16LE(20, 4);
      c.writeUInt16LE(20, 6);
      c.writeUInt16LE(0x0800, 8);
      c.writeUInt16LE(e.method, 10);
      c.writeUInt32LE(e.time >>> 0, 12);
      c.writeUInt32LE(e.crc, 16);
      c.writeUInt32LE(e.packed, 20);
      c.writeUInt32LE(e.size, 24);
      c.writeUInt16LE(e.name.length, 28);
      c.writeUInt32LE(e.offset, 42);
      parts.push(c, e.name);
    }
    const dir = Buffer.concat(parts);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(dir.length, 12);
    end.writeUInt32LE(this.offset, 16);
    await this.fd.write(Buffer.concat([dir, end]));
    await this.fd.close();
  }
}

/** A safe relative path inside the target folder, or null for anything sneaky. */
export function safeName(name: string): string | null {
  if (!name || name.includes("\0") || isAbsolute(name) || /^[a-zA-Z]:/.test(name)) return null;
  const n = normalize(name.replace(/\\/g, "/")).replace(/\\/g, "/");
  if (n.startsWith("../") || n === ".." || n.split("/").includes("..")) return null;
  return n;
}

/** Lists a ZIP's entries and extracts the wanted ones into dir. Checks every CRC. */
export async function unzip(file: string, dir: string, want: (name: string) => boolean = () => true) {
  const fh = await open(file, "r");
  try {
    const size = (await fh.stat()).size;
    const tailLen = Math.min(size, 22 + 65535);
    const tail = Buffer.alloc(tailLen);
    await fh.read(tail, 0, tailLen, size - tailLen);
    let e = -1;
    for (let i = tailLen - 22; i >= 0; i--)
      if (tail.readUInt32LE(i) === 0x06054b50) {
        e = i;
        break;
      }
    if (e < 0) throw new Error("This isn't a Content Studio backup (no ZIP directory).");
    const count = tail.readUInt16LE(e + 10);
    const dirSize = tail.readUInt32LE(e + 12);
    const dirOff = tail.readUInt32LE(e + 16);
    if (dirOff + dirSize > size) throw new Error("The backup file is cut short.");
    const cd = Buffer.alloc(dirSize);
    await fh.read(cd, 0, dirSize, dirOff);
    const names: string[] = [];
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error("The backup's file list is damaged.");
      const method = cd.readUInt16LE(p + 10);
      const crc = cd.readUInt32LE(p + 16);
      const packed = cd.readUInt32LE(p + 20);
      const usize = cd.readUInt32LE(p + 24);
      const nlen = cd.readUInt16LE(p + 28);
      const xlen = cd.readUInt16LE(p + 30);
      const clen = cd.readUInt16LE(p + 32);
      const off = cd.readUInt32LE(p + 42);
      const raw = cd.subarray(p + 46, p + 46 + nlen).toString("utf8");
      p += 46 + nlen + xlen + clen;
      if (raw.endsWith("/")) continue;
      const name = safeName(raw);
      if (!name) throw new Error(`The backup has an unsafe file name (${raw.slice(0, 60)}).`);
      names.push(name);
      if (!want(name)) continue;
      const lh = Buffer.alloc(30);
      await fh.read(lh, 0, 30, off);
      if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error("The backup is damaged.");
      const start = off + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
      const body = Buffer.alloc(packed);
      await fh.read(body, 0, packed, start);
      const data = method === 0 ? body : method === 8 ? await inflate(body) : null;
      if (!data) throw new Error("The backup uses a compression this app can't read.");
      if (data.length !== usize || crc32(data) >>> 0 !== crc) throw new Error(`The backup is damaged (${name}).`);
      const out = join(dir, ...name.split("/"));
      if (!out.startsWith(normalize(dir) + sep)) throw new Error("Unsafe path in backup.");
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, data);
    }
    return names;
  } finally {
    await fh.close();
  }
}

// ---- whole-file encryption: "CSBK1" + salt(16) + iv(12) + ciphertext + tag(16) ----

const MAGIC = Buffer.from("CSBK1");
const KDF = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const keyFrom = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, bad) => scrypt(password.normalize("NFKC"), salt, 32, KDF, (e, k) => (e ? bad(e) : ok(k))));

export async function isEncrypted(file: string) {
  const fh = await open(file, "r");
  try {
    const b = Buffer.alloc(5);
    await fh.read(b, 0, 5, 0);
    return b.equals(MAGIC);
  } finally {
    await fh.close();
  }
}

async function writeAll(out: ReturnType<typeof createWriteStream>, chunk: Buffer) {
  if (chunk.length && !out.write(chunk)) await once(out, "drain");
}
const endStream = (out: ReturnType<typeof createWriteStream>) =>
  new Promise<void>((ok, bad) => {
    out.once("error", bad);
    out.end(() => ok());
  });

export async function encryptFile(src: string, dest: string, password: string) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await keyFrom(password, salt), iv);
  const out = createWriteStream(dest);
  out.on("error", () => {}); // surfaced by endStream / write failures below
  await writeAll(out, Buffer.concat([MAGIC, salt, iv]));
  for await (const chunk of createReadStream(src)) await writeAll(out, cipher.update(chunk as Buffer));
  await writeAll(out, Buffer.concat([cipher.final(), cipher.getAuthTag()]));
  await endStream(out);
}

export async function decryptFile(src: string, dest: string, password: string) {
  const size = (await stat(src)).size;
  if (size < 5 + 16 + 12 + 16) throw new Error("The backup file is too small.");
  const fh = await open(src, "r");
  const head = Buffer.alloc(33);
  const tag = Buffer.alloc(16);
  await fh.read(head, 0, 33, 0);
  await fh.read(tag, 0, 16, size - 16);
  await fh.close();
  const decipher = createDecipheriv(
    "aes-256-gcm",
    await keyFrom(password, head.subarray(5, 21)),
    head.subarray(21, 33),
  );
  decipher.setAuthTag(tag);
  const out = createWriteStream(dest);
  let failed: Error | null = null;
  out.on("error", (e) => (failed = e));
  try {
    if (size > 33 + 16)
      for await (const chunk of createReadStream(src, { start: 33, end: size - 17 }))
        await writeAll(out, decipher.update(chunk as Buffer));
    await writeAll(out, decipher.final());
    await endStream(out);
    if (failed) throw failed;
  } catch {
    await new Promise<void>((ok) => {
      if (out.closed) return ok();
      out.once("close", () => ok());
      out.destroy();
    });
    await rm(dest, { force: true });
    throw new Error("Wrong backup password, or the file is damaged.");
  }
}

/** A transform that counts bytes and stops past a limit (uploads). */
export function byteLimit(max: number) {
  let n = 0;
  return new Transform({
    transform(chunk: Buffer, _e, cb) {
      n += chunk.length;
      if (n > max) cb(new Error("The file is too big."));
      else cb(null, chunk);
    },
  });
}
