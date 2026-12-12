// Prints the verdicts for each demo shop (the video shows this).
import { MODES, runScenario } from "./scenario.js";

for (const mode of MODES) {
  console.log(`\n=== demo shop: ${mode} ===`);
  for (const { title, result } of await runScenario(mode)) {
    console.log(`  ${title}: ${result.verdict}`);
    for (const f of result.findings) console.log(`     - ${f.code}: ${f.detail}`);
  }
}
