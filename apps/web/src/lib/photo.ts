/**
 * Turns a picture from the phone's gallery or camera into a small square (center crop),
 * so the upload stays around 20 KB however large the original is.
 */
export async function squarePhoto(file: File, size = 256): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('این فایل عکس قابل خواندن نیست');
  });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  let url = canvas.toDataURL('image/webp', 0.85);
  if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', 0.85); // older browsers
  return url;
}
