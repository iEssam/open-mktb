"use client";

export class ImageError extends Error {
  constructor(readonly code: "notImage" | "compressionFailed" | "uploadFailed") { super(code); this.name = "ImageError"; }
}

export async function compressSquare(file: File, size = 256, quality = 0.82): Promise<{ dataUrl: string; bytes: number; blob: Blob }> {
  if (!file.type.startsWith("image/")) throw new ImageError("notImage");
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  const target = Math.min(size, side);

  const canvas = document.createElement("canvas");
  canvas.width = target;
  canvas.height = target;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, target, target);
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new ImageError("compressionFailed"))), "image/webp", quality),
  );
  const dataUrl = await new Promise<string>((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.readAsDataURL(blob);
  });
  return { dataUrl, bytes: blob.size, blob };
}

/** Avatars are shown at 108px at most and travel with every member list, so keep them small. */
export const AVATAR_PX = 128;
export const AVATAR_QUALITY = 0.8;

export const formatBytes = (n: number, locale: string) => new Intl.NumberFormat(`${locale}-u-nu-latn`, {
  style: "unit", unit: n < 1024 ? "byte" : "kilobyte", unitDisplay: "short", maximumFractionDigits: 0,
}).format(n < 1024 ? n : n / 1024);
