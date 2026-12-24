import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  // Workers AI only runs remotely and needs a Cloudflare login, so local dev leaves it off.
  plugins: mode === "test" ? [] : [react(), cloudflare({ remoteBindings: false })],
}));
