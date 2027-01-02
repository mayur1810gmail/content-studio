// Stand-in for the Claude CLI (Phase 4 prompts). No network, no cost.
let p = ""; process.stdin.on("data", d => p += d).on("end", () => {
  if (p.includes("Write this week's review")) {
    if (!p.includes("By platform")) { console.error("stats missing"); process.exit(3); }
    return console.log("Here you go:\n```json\n" + JSON.stringify({
      summary: "Horror in Hinglish carried the week.",
      wins: ["Instagram Reel horror got the most views"], problems: ["Cat English posts lag"],
      lessons: ["Hinglish horror beats English cat clips on Reels"], keep: ["Daily horror Short"], change: ["Shorter intros"], stop: ["Long captions"],
      actions: [{ text: "Post one Hinglish horror Reel a day", why: "best average views" }, "Enter numbers every Sunday"],
      ideas: [{ text: "Part 2 of the 2am office story", language: "Hinglish", why: "best post" }],
    }) + "\n```");
  }
  if (p.includes("You write brand pitches")) {
    if (!p.includes("Last 30 days")) { console.error("kit missing"); process.exit(3); }
    return console.log(JSON.stringify({ subject: "Cat + story collab", email: "Hi team,\nMy cat videos...", dm: "Hi! Quick idea...",
      sample_ad: { title: "Midnight snack", hook: "Something was eating at 2am", scenes: [
        { narration: "2 baje kitchen se awaaz aayi.", visual: "dark kitchen" },
        { narration: "Billi ne bowl dhoondh liya.", visual: "cat with food bowl" },
        { narration: "Asli darr: khana khatam.", visual: "empty bowl, product box" }] } }));
  }
  if (p.includes("You are the analyst")) { const ids=[...p.matchAll(/- id (\d+):/g)].map(m=>+m[1]); return console.log(JSON.stringify(ids.map(id=>({id,score:50,tags:["x"],reason:"r"})))); }
  console.error("unknown prompt"); process.exit(2);
});
