import type { ImageMetadata } from "astro";

const files = import.meta.glob<ImageMetadata>("/src/assets/images/*.{avif,jpeg,jpg,png,svg,webp}", {
  eager: true,
  import: "default",
});

/** Finds the picture that a content file names. A wrong name stops the build. */
export const getContentImage = (name: string): ImageMetadata => {
  const image = files[`/src/assets/images/${name}`];

  if (!image) {
    throw new Error(`The image "${name}" does not exist in src/assets/images.`);
  }

  return image;
};
