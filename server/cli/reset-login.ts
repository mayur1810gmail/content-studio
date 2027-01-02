/**
 * npm run reset-login — forgot your password? This removes the login only
 * (account, sessions, 2-step). Every other record stays. Open the app and
 * create the account again. Needs access to this computer, on purpose.
 */
import "../env.ts";
import { createInterface } from "node:readline/promises";
import { resetLogin } from "../auth.ts";

const yes = process.argv.includes("--yes");
if (!yes) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question("This removes your login (not your content). Type RESET to continue: ");
  rl.close();
  if (a.trim() !== "RESET") {
    console.log("Nothing changed.");
    process.exit(0);
  }
}
resetLogin();
console.log("Login removed. Open the app and create your account again.");
