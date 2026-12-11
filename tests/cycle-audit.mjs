import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const roots = ["frontend", "backend/src"].map((dir) => path.join(root, dir));
const skip = new Set(["node_modules", ".next", "dist", "uploads"]);

const patterns = [
  { name: "setInterval", re: /setInterval\s*\(/g },
  { name: "setTimeout", re: /setTimeout\s*\(/g },
  { name: "requestAnimationFrame", re: /requestAnimationFrame\s*\(/g },
  { name: "while-true", re: /while\s*\(\s*true\s*\)/g },
  { name: "websocket", re: /new\s+WebSocket\s*\(|EventSource\s*\(/g },
];

async function files(dir, found = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (skip.has(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await files(full, found);
    } else if (/\.(ts|tsx|js|jsx|css)$/.test(entry.name)) {
      found.push(full);
    }
  }
  return found;
}

const hits = [];
for (const dir of roots) {
  for (const file of await files(dir)) {
    const text = await readFile(file, "utf8");
    for (const pattern of patterns) {
      const count = text.match(pattern.re)?.length ?? 0;
      if (count > 0) {
        hits.push({ file: path.relative(root, file), pattern: pattern.name, count });
      }
    }
  }
}

let processes = "";
try {
  const { stdout } = await exec("ps", ["-ax", "-o", "pid=,pcpu=,etime=,command="]);
  processes = stdout
    .split("\n")
    .filter((line) => /next dev|dist\/http\.js/.test(line) && !/awk|grok-agent/.test(line))
    .join("\n");
} catch {
  processes = "процессы не прочитаны";
}

console.log(
  JSON.stringify(
    {
      repeatingTimersInApp: hits.filter((hit) => hit.pattern === "setInterval" || hit.pattern === "while-true"),
      oneShotTimers: hits.filter((hit) => hit.pattern === "setTimeout"),
      animationFrames: hits.filter((hit) => hit.pattern === "requestAnimationFrame"),
      sockets: hits.filter((hit) => hit.pattern === "websocket"),
      processes,
    },
    null,
    2,
  ),
);
