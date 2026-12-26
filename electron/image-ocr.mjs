import { fork } from 'node:child_process'
import { recognizeWindows } from './ocr-windows.mjs'

// One process, one image at a time. There is no text cache. Keep the models
// warm briefly for the next screenshot, then release all native memory.
let entry,
  child,
  idle,
  active,
  epoch = 0
const pending = []
const requests = new Map()
export function configureOcr(file) {
  if (entry !== file) stopOcr()
  entry = file
}
function dispose() {
  clearTimeout(idle)
  const old = child
  child = undefined
  old?.kill()
}
const cancelled = () => new Error('已取消识别。')
const failure = (code) => Object.assign(new Error(code), { code })
function invoke(job, signal) {
  return new Promise((resolve, reject) => {
    clearTimeout(idle)
    const env = { ELECTRON_RUN_AS_NODE: '1', ORT_DISABLE_TELEMETRY: '1' }
    for (const [k, v] of Object.entries(process.env)) {
      if (
        /^(systemroot|windir|path|temp|tmp|homedrive|homepath|userprofile|localappdata|appdata|processor_architecture|os)$/i.test(
          k
        )
      )
        env[k] = v
    }
    const p = (child ??= fork(entry, [], {
      env,
      serialization: 'advanced',
      execArgv: [],
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    }))
    let finished = false
    const timer = setTimeout(() => end('TIMEOUT'), job.mode === 'fine' ? 180000 : 120000)
    const abort = () => end('ABORT')
    const error = () => end('ENGINE')
    const message = (reply) => {
      if (reply?.error) return end(reply.error)
      const data = reply?.result
      if (typeof data?.text !== 'string' || !Array.isArray(data.boxes)) return end('ENGINE')
      end(null, data)
    }
    function end(code, result) {
      if (finished) return
      finished = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      p.off('error', error)
      p.off('exit', error)
      p.off('message', message)
      if (code && child === p) dispose()
      if (!code && child === p) {
        idle = setTimeout(dispose, 45000)
        idle.unref()
      }
      if (code) reject(failure(code))
      else resolve(result)
    }
    signal.addEventListener('abort', abort, { once: true })
    p.once('message', message)
    p.once('error', error)
    p.once('exit', error)
    if (!p.listenerCount('close')) {
      p.once('close', () => {
        if (child === p) child = undefined
      })
    }
    try {
      p.send(job, (err) => {
        if (err) error()
      })
    } catch {
      error()
    }
  })
}
async function work(job, signal) {
  if (job.mode !== 'windows') {
    try {
      return await invoke(job, signal)
    } catch (e) {
      if (signal.aborted) throw cancelled()
      if (e.code === 'SIZE' || e.code === 'LIMIT') throw Error('图片过大或文字过多，请分段裁剪后识别。')
      if (e.code === 'TIMEOUT') throw Error('识别用时过长，请裁剪后重试，或切换到系统识别。')
      if (e.code === 'REGION') throw Error('选区超出原图，请重新框选。')
      if (e.code === 'FORMAT') throw Error('请先将图片转换为普通 PNG。')
      try {
        const result = await recognizeWindows(job.png, signal, job.region)
        return { ...result, fallback: true }
      } catch {
        throw Error('离线识别组件和 Windows 识别都未能读取图片。请检查原图或修复桌面助手安装。')
      }
    }
  }
  return recognizeWindows(job.png, signal, job.region)
}
async function drain() {
  if (active || !pending.length) return
  const request = (active = pending.shift())
  const { job, controller, resolve, reject, detach } = request
  const start = performance.now(),
    version = epoch
  try {
    const result = await work(job, controller.signal)
    if (version !== epoch || controller.signal.aborted) throw cancelled()
    // Map both engines back to original pixels for the preview and highlights.
    if (job.region) {
      const { x, y } = job.region
      result.boxes = result.boxes.map((b) => ({ ...b, x: b.x + x, y: b.y + y }))
    }
    resolve({ ...result, elapsedMs: Math.round(performance.now() - start), mode: job.mode })
  } catch (e) {
    reject(controller.signal.aborted ? cancelled() : e)
  } finally {
    detach()
    active = undefined
    void drain()
  }
}
export function recognize(png, mode = 'auto', signal, region) {
  if (!entry) return Promise.reject(Error('本机识别尚未就绪。'))
  if (signal?.aborted) return Promise.reject(cancelled())
  if (pending.length >= 4) return Promise.reject(Error('识别队列已满，请稍后重试。'))
  const job = {
    png,
    mode: ['fine', 'windows'].includes(mode) ? mode : 'auto',
  }
  if (region !== undefined) {
    const { x, y, width, height } = region || {}
    if (
      ![x, y, width, height].every(Number.isInteger) ||
      x < 0 ||
      y < 0 ||
      width < 4 ||
      height < 4 ||
      x + width > 30000 ||
      y + height > 30000 ||
      width * height > 32000000
    )
      return Promise.reject(Error('选区无效，请重新框选。'))
    job.region = { x, y, width, height }
  }
  return new Promise((resolve, reject) => {
    const controller = new AbortController()
    const detach = () => signal?.removeEventListener('abort', abort)
    const request = { job, controller, resolve, reject, detach }
    function abort() {
      controller.abort()
      const at = pending.indexOf(request)
      if (at >= 0) {
        pending.splice(at, 1)
        reject(cancelled())
      }
    }
    signal?.addEventListener('abort', abort, { once: true })
    pending.push(request)
    void drain()
  })
}
export function stopOcr() {
  epoch++
  for (const request of requests.values()) request.abort()
  requests.clear()
  for (const req of pending.splice(0)) {
    req.detach()
    req.reject(cancelled())
  }
  active?.controller.abort()
  dispose()
}

function asPng(input) {
  const prefix = 'data:image/png;base64,'
  const limit = 96 * 1024 ** 2
  if (typeof input === 'string' && input.startsWith(prefix) && input.length <= prefix.length + limit * 4 / 3)
    input = Buffer.from(input.slice(prefix.length), 'base64')
  if (!(input instanceof Uint8Array) || input.length < 33 || input.length > limit)
    throw Error('请选择有效的图片，PNG 数据需在 96 MB 内。')
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.length)
  if (bytes.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452')
    throw Error('图片格式无效，请重新选择图片。')
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20)
  if (!w || !h || w * h > 32000000 || Math.max(w, h) > 30000)
    throw Error('图片过大或尺寸无效，请分段裁剪后识别。')
  return bytes
}

// Only the application's main document can submit a PNG. Neither an arbitrary
// path nor a URL from the renderer is opened by the main process or worker.
export function registerImageOcr(ipcMain, getWindow, url) {
  const trusted = ({ sender, senderFrame }) =>
    sender === getWindow()?.webContents && senderFrame === sender.mainFrame && senderFrame?.url === url
  const invalid = { success: false, error: '无法处理此识别请求。' }
  ipcMain.handle('ocr-image', async (event, image, mode, key = 'default', region) => {
    if (!trusted(event) || typeof key !== 'string' || !key || key.length > 80 || requests.has(key))
      return invalid
    if (requests.size >= 2) return { success: false, error: '识别任务繁忙，请稍后重试。' }
    const controller = new AbortController()
    requests.set(key, controller)
    try {
      const result = await recognize(asPng(image), mode, controller.signal, region)
      return { success: true, ...result }
    } catch (error) {
      return { success: false, error: error.message || '识别失败，请重新选择图片。' }
    } finally {
      if (requests.get(key) === controller) requests.delete(key)
    }
  })
  ipcMain.handle('ocr-cancel', (event, key) => {
    if (trusted(event)) requests.get(key)?.abort()
  })
}
