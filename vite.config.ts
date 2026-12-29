import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { readFileSync } from "node:fs";

export default defineConfig({
  base: "./",
  plugins: [
    viteSingleFile(),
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
