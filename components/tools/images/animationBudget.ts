import type { ParsedGif } from 'gifuct-js';

export const MAX_DECODED_FRAMES = 500;
export const MAX_FRAME_PIXELS = 4096 * 4096;
export const MAX_TOTAL_PIXELS = 160_000_000;
export const MAX_ZIP_BYTES = 128 * 1024 * 1024;

export function checkFrameBudget(width: number, height: number, count: number) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_DECODED_FRAMES) {
    throw new Error('动画需要 1 至 500 帧，请截取较短片段后重试。');
  }
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 ||
      width * height > MAX_FRAME_PIXELS) {
    throw new Error('动画画布尺寸无效或单帧超过像素上限。');
  }
  if (count * width * height > MAX_TOTAL_PIXELS) {
    throw new Error('累计帧像素过大，请降低分辨率或截取较短片段。');
  }
}

export function checkLottieBudget(data: { w: number; h: number; ip: number; op: number; fr: number }) {
  if (!data || !Number.isFinite(data.ip) || !Number.isFinite(data.op) || !Number.isFinite(data.fr) || data.fr <= 0) {
    throw new Error('Lottie 帧范围或帧率无效。');
  }
  checkFrameBudget(data.w, data.h, Math.ceil(data.op - data.ip));
}

export function planGif(gif: ParsedGif) {
  const images = gif.frames.filter(frame => 'image' in frame);
  const { width, height } = gif.lsd;
  checkFrameBudget(width, height, images.length);
  for (const { image } of images) {
    const patch = image.descriptor;
    if (patch.left < 0 || patch.top < 0 || patch.width <= 0 || patch.height <= 0 ||
        patch.left + patch.width > width || patch.top + patch.height > height) {
      throw new Error('GIF 帧区域超出画布。');
    }
  }
  return images;
}
