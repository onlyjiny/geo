// Local dev: load the single .env at the repo root (shared with worker/).
// On Vercel there is no such file and the platform's environment variables are used.
import path from "node:path";
import { loadEnvConfig } from "@next/env";

const cwd = process.cwd();
loadEnvConfig(path.basename(cwd) === "web" ? path.resolve(cwd, "..") : cwd, process.env.NODE_ENV !== "production");
