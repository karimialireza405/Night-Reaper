import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { copyFileSync, readFileSync } from "node:fs";

export default defineConfig({
  base: "./",
  plugins: [
    viteSingleFile(),
    {
      name: "standalone",
      apply: "build",
      closeBundle() {
        copyFileSync("dist/index.html", "dist/Night-Reaper.html");
      },
    },
    {
      name: "bundle-licenses",
      transformIndexHtml(html) {
        return html.replace(
          "</body>",
          "<!--\n" + readFileSync("THIRD_PARTY.txt", "utf8") + "\n-->\n</body>",
        );
      },
    },
  ],
  build: { target: "es2022" },
});
