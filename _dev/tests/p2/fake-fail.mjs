// Stand-in for the Claude CLI: answers by role. No network, no cost.
const web = process.argv.includes("--allowedTools");
let p = ""; process.stdin.on("data", d => p += d).on("end", () => {
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };
  if (p.includes("You are the researcher")) return console.log(`## Angle\nAn office at 2am that types by itself. (web=${web})\n\n## Hooks\n1. a\n2. b\n3. c\n\n## Facts\nNone`);
  if (p.includes("You are the scriptwriter")) return console.log("Raat 2 Baje\n\nOffice khali tha. Phir keyboard chalne laga. Screen par likha: peeche mat dekhna.");
  if (p.includes("You are the director") && !process.env.FIXED) { console.error("boom"); process.exit(1); } if (p.includes("You are the director")) return console.log('```json\n{"look":"2D cartoon, dark","scenes":[{"narration":"Office khali tha.","visual":"empty office at night","seconds":5},{"narration":"Phir keyboard chalne laga.","visual":"keyboard keys pressing alone","seconds":6}]}\n```');
  if (p.includes("You are the caption writer")) return console.log('[{"platform":"YouTube Short","title":"Raat 2 Baje","body":"script"},{"platform":"Instagram Post","title":"IG","body":"cap"},{"platform":"LinkedIn","title":"LI","body":"post"},{"platform":"Calendar","title":"Plan","body":"7 days"}]');
  if (p.includes("You are the planner")) return console.log(JSON.stringify([{platform:"YouTube Short",date:day(1),time:"19:30",reason:"x"},{platform:"Instagram Post",date:day(2),time:"13:00"},{platform:"LinkedIn",date:"1999-01-01"}]));
  if (p.includes("You are the analyst")) { const ids=[...p.matchAll(/- id (\d+):/g)].map(m=>+m[1]); return console.log(JSON.stringify(ids.map((id,i)=>({id,score:90-i*10,tags:["Horror","hindi"],reason:"good hook"})))); }
  console.error("unknown prompt"); process.exit(2);
});
