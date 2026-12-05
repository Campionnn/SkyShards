import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { SITE_URL } from "./routes";

// Link previews (Discord, X, Slack…) use og:image / twitter:image from index.html, which every route page
// inherits (staticPages.ts copies the template). The old URL pointed at a file that didn't exist, so every
// preview went out without an image (PLAN P8.1). This keeps the tags on a real 1200×630 PNG in public/.
const root = resolve(__dirname, "../..");
const html = readFileSync(resolve(root, "index.html"), "utf-8");
const meta = (property: string) => html.match(new RegExp(`<meta property="${property}" content="([^"]*)"`))?.[1];

describe("social preview image", () => {
  it("og:image and twitter:image name the same file under public/", () => {
    const url = meta("og:image");
    expect(url).toBe(`${SITE_URL}/og-image.png`);
    expect(meta("twitter:image")).toBe(url);
    expect(html).toContain(`"screenshot": "${url}"`);
  });

  it("is a PNG of the size the tags declare", () => {
    const png = readFileSync(resolve(root, "public/og-image.png"));
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    // IHDR: width and height are big-endian at bytes 16 and 20.
    expect(png.readUInt32BE(16)).toBe(Number(meta("og:image:width")));
    expect(png.readUInt32BE(20)).toBe(Number(meta("og:image:height")));
    expect(png.length).toBeLessThan(1_000_000);
  });
});
