import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Avoids Turbopack misdetecting the workspace root from the sibling lockfile in ../ (SOT dashboard notes).
  turbopack: { root: __dirname },
};
export default nextConfig;
