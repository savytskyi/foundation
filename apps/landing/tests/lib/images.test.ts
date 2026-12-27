import { describe, expect, it } from "vitest";
import { getContentImage } from "../../src/lib/images";

describe("content images", () => {
  it("finds a picture by its file name", () => {
    expect(getContentImage("hero-main.svg")).toBeTruthy();
  });

  it("names a picture that does not exist", () => {
    expect(() => getContentImage("missing.png")).toThrow('"missing.png" does not exist in src/assets/images');
  });
});
