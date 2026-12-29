// A canvas that is larger than the browser takes, by a side or by its pixels, stays blank and says nothing: Safari draws 16
// million at most

export const maxBitmapSide = 16_384
export const maxBitmapPixels = 16_000_000

export interface Size {
  width: number
  height: number
}

export const fitsCanvas = ({ width, height }: Size): boolean => Math.max(width, height) <= maxBitmapSide && width * height <= maxBitmapPixels
