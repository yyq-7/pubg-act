const { execFileSync } = require("child_process");
const path = require("path");

const packageJson = require(path.join(__dirname, "..", "package.json"));
const electronVersion = String(packageJson.dependencies.electron || "").replace(/^[^\d]*/, "");

if (!electronVersion) {
  console.error("Unable to determine Electron version from package.json");
  process.exit(1);
}

try {
  execFileSync(
    "npm",
    ["rebuild", "better-sqlite3"],
    {
      cwd: path.join(__dirname, ".."),
      stdio: "inherit",
      env: {
        ...process.env,
        npm_config_runtime: "electron",
        npm_config_target: electronVersion,
        npm_config_disturl: "https://electronjs.org/headers"
      }
    }
  );
} catch (error) {
  process.exit(error.status || 1);
}
