import type { BrowserWindow, IpcMain } from 'electron'

export type OcrMode = 'auto' | 'fine' | 'windows'
export type OcrRegion = { x: number; y: number; width: number; height: number }
export type OcrBox = OcrRegion & {
  text: string
  row: number
  confidence?: number
  uncertain?: boolean
}
export type OcrResult = {
  text: string
  language: string
  boxes: OcrBox[]
  engine: string
  angle?: number
  fallback?: boolean
  mode: OcrMode
  elapsedMs: number
  uncertain: number
}
export function configureOcr(file: string): void
export function recognize(
  png: Uint8Array,
  mode?: OcrMode,
  signal?: AbortSignal,
  region?: OcrRegion
): Promise<OcrResult>
export function stopOcr(): void
export function registerImageOcr(ipc: IpcMain, getWindow: () => BrowserWindow | null, url: string): void
