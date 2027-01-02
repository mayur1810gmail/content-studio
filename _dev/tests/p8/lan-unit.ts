// Unit checks for the phone guard, run with LAN_ACCESS=yes but WITHOUT listening on Wi-Fi:
// fake request objects stand in for a phone on the home network.
import { claimPairing, guard, isLan, isLoopback, startPairing } from "../../../server/lan.ts";
import { isPrivateAddress } from "../../../server/trends.ts";

const ok = (c: boolean, label: string) => console.log(`${c ? "PASS" : "FAIL"} ${label}`);

type Out = { status: number; redirect?: string; next: boolean; cookie?: string };
function run(ip: string, path: string, opts: { host?: string; cookie?: string } = {}): Out {
  const out: Out = { status: 200, next: false };
  const req: any = { socket: { remoteAddress: ip }, headers: { host: opts.host ?? "127.0.0.1:3001", cookie: opts.cookie }, path };
  const res: any = {
    status(n: number) {
      out.status = n;
      return this;
    },
    json() {
      return this;
    },
    redirect(code: number, to: string) {
      out.status = code;
      out.redirect = to;
    },
    setHeader(k: string, v: string) {
      if (k === "Set-Cookie") out.cookie = v;
    },
  };
  guard(req, res, () => (out.next = true));
  return out;
}

ok(isLan("192.168.1.20") && isLan("10.0.0.3") && isLan("172.20.1.1") && !isLan("172.32.0.1") && !isLan("8.8.8.8"), "home-network address ranges");
ok(isLoopback("127.0.0.1") && isLoopback("::1") && isLoopback("::ffff:127.0.0.1") && !isLoopback("192.168.1.2"), "loopback detection");
ok(isPrivateAddress("10.1.2.3") && isPrivateAddress("169.254.169.254") && isPrivateAddress("::1") && isPrivateAddress("::ffff:192.168.0.1") && !isPrivateAddress("142.250.0.1"), "private address check for feeds");

ok(run("127.0.0.1", "/api/ideas").next, "laptop always allowed");
ok(run("8.8.8.8", "/api/ideas", { host: "127.0.0.1" }).status === 403, "internet address refused");
const phoneHost = { host: "127.0.0.1:3001" };
ok(run("192.168.1.20", "/api/ideas", phoneHost).status === 401, "unpaired phone gets 401 on the API");
const page = run("192.168.1.20", "/", phoneHost);
ok(page.status === 302 && page.redirect === "/pair", "unpaired phone is sent to the pairing page");
ok(run("192.168.1.20", "/api/phone/claim", phoneHost).next && run("192.168.1.20", "/manifest.webmanifest", phoneHost).next, "pairing page and manifest open");
ok(run("192.168.1.20", "/api/ideas", { host: "evil.example" }).status === 403, "foreign host refused for phones too");

// Pairing: wrong codes, then the right one; the cookie then lets the phone in.
const { code } = startPairing();
const claim = (c: string, ip = "192.168.1.20") => {
  const out: Out = { status: 200, next: false };
  const res: any = { setHeader: (k: string, v: string) => k === "Set-Cookie" && (out.cookie = v) };
  try {
    claimPairing({ socket: { remoteAddress: ip } } as any, res, { code: c, name: "Pixel" });
  } catch (e) {
    out.status = (e as { status: number }).status;
  }
  return out;
};
const wrong = code === "000000" ? "111111" : "000000";
ok(claim(wrong, "192.168.1.30").status === 400, "wrong code refused");
const good = claim(code, "192.168.1.31");
ok(good.status === 200 && /HttpOnly/.test(good.cookie ?? "") && /SameSite=Strict/.test(good.cookie ?? ""), "right code pairs the phone (HttpOnly, SameSite=Strict cookie)");
ok(claim(code, "192.168.1.32").status === 400, "code works only once");
const token = (good.cookie ?? "").split(";")[0];
ok(run("192.168.1.20", "/api/ideas", { ...phoneHost, cookie: token }).next, "paired phone allowed");
ok(run("192.168.1.20", "/api/ideas", { ...phoneHost, cookie: "cs_device=forged-token-abcdefghijklmnop" }).status === 401, "forged cookie refused");

// Brute force: 5 tries a minute per address, and the code dies after 5 wrong guesses.
startPairing();
for (let i = 0; i < 5; i++) claim("123456", "192.168.1.40");
ok(claim("123456", "192.168.1.40").status === 429, "too many tries from one phone blocked");
