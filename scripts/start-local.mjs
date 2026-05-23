import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptsDir, "..");
const astroCli = resolve(root, "node_modules", "astro", "astro.js");
const server = resolve(root, "server.mjs");

await run(process.execPath, [astroCli, "build"], {
  ...process.env,
  ASTRO_TELEMETRY_DISABLED: "1"
});

await run(process.execPath, ["--no-warnings", server], process.env);

function run(command, args, env) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, {
      cwd: root,
      env,
      shell: false,
      stdio: "inherit"
    });

    child.on("error", rejectRun);
    child.on("exit", (code) => {
      if (code === 0) {
        resolveRun();
      } else {
        rejectRun(new Error(`${command} termino con codigo ${code}`));
      }
    });
  });
}
