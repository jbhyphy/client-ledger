import { run } from "./src/cli.ts";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { createInterface } from "node:readline/promises";

const __dirname = dirname(fileURLToPath(import.meta.url));

const rl = createInterface({ input: process.stdin, output: process.stdout });

const code = await run(process.argv.slice(2), __dirname, {
  out: (s) => console.log(s),
  err: (s) => console.error(s),
  today: () => new Date().toISOString().slice(0, 10),
  prompt: async (q) => rl.question(q),
});

rl.close();
process.exit(code);
