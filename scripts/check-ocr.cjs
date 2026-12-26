// Hidden integration test. All sample data is synthetic. No clipboard monitor,
// global hotkeys, real clipboard or user's application profile are opened.
const { app, BrowserWindow, ipcMain } = require('electron')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const profile = fs.mkdtempSync(path.join(tmpdir(), 'desktop-ocr-'))
app.setPath('userData', profile)
app.disableHardwareAcceleration()
let win, ocr

async function check() {
  const repo = path.resolve(__dirname, '..')
  const packaged = process.argv.includes('--packaged')
  const resources = path.join(repo, 'build-output/win-unpacked/resources')
  const root = packaged ? path.join(resources, 'app.asar') : repo
  const entry = path.join(root, 'dist/index.html')
  ocr = await import('../electron/image-ocr.mjs')
  ocr.configureOcr(packaged
    ? path.join(resources, 'local-ocr/worker.cjs')
    : path.join(repo, 'electron/ocr/worker.cjs'))
  const js = (code) => win.webContents.executeJavaScript(code)
  const has = (selector) => js('!!document.querySelector(' + JSON.stringify(selector) + ')')
  const click = (selector) => js('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const byName = (name) => js(
    'Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()===' +
    JSON.stringify(name) + ').click()'
  )
  const until = async (fn, name) => {
    const start = Date.now()
    while (!await fn()) {
      if (Date.now() - start > 30000) throw Error('Timeout: ' + name)
      await wait(50)
    }
  }
  win = new BrowserWindow({
    show: false, width: 1000, height: 700, frame: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      preload: path.join(root, 'dist-electron/preload.js'),
    },
  })
  ocr.registerImageOcr(ipcMain, () => win, pathToFileURL(entry).href)
  await win.loadFile(entry)
  await until(() => has('.nav-item'), 'sidebar')
  const norm = (t) => t.normalize('NFKC').replace(/\s+/g, '')
  const image = await js(`(()=>{
    const c=document.createElement('canvas')
    c.width=680;c.height=360
    const g=c.getContext('2d')
    g.fillStyle='#f9fbff';g.fillRect(0,0,680,360)
    g.fillStyle='#242c49';g.font='bold 27px "Microsoft YaHei"';g.fillText('项目周报',36,54)
    g.strokeStyle='#dce4ed';g.beginPath();g.moveTo(36,82);g.lineTo(644,82);g.stroke()
    g.fillStyle='#273855';g.font='19px "Microsoft YaHei"'
    g.fillText('会议时间 2026-12-26 14:30',36,131)
    g.fillText('本周已完成 18 项工作',36,177)
    g.fillText('下一步  复核文档和导出数据',36,221)
    g.fillStyle='#2b416d';g.fillRect(36,259,608,63)
    g.font='16px "Microsoft YaHei"';g.fillStyle='#fff'
    g.fillText('Project Alpha   进度 85%',54,296)
    return c.toDataURL()
  })()`)
  const schedules = () => js('localStorage.getItem("desktop-assistant-schedules")')
  const before = await schedules()
  let copied = ''
  ipcMain.handle('clipboard-history-get', () => [
    { id: '1', timestamp: 1, type: 'image', content: image },
    { id: '2', timestamp: 2, type: 'text', content: 'Example' },
  ])
  ipcMain.handle('clipboard-write', (_, text) => { copied = text; return true })
  ipcMain.handle('clipboard-read-image', () => image)
  const value = await js('window.electronAPI.ocrImage(' + JSON.stringify(image) + ')')
  assert.equal(value.success, true, value.error)
  assert.equal(value.engine, 'PP-OCRv6')
  for (const wanted of ['项目周报', '2026-12-26', '14:30', '18项工作', '复核文档', 'Alpha', '85%'])
    assert.ok(norm(value.text).includes(wanted), 'Missing ' + wanted)
  assert.match(value.text, /会议时间 +2026-12-26 +14:30/)
  assert.match(value.text, /本周已完成 +18 +项工作/)
  assert.match(value.text, /下一步 +复核文档/)
  for (const b of value.boxes)
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= 680 && b.y + b.height <= 360)
  const recognized = () => until(
    () => js('document.querySelector(".ocr-result textarea")?.value.includes("Alpha") && !document.querySelector(".ocr-sheet progress")'),
    'recognize text'
  )
  await click('.nav-item:nth-child(3)')
  await click('.tool-card:nth-child(2)')
  await until(() => has('.history-image'), 'clipboard history')
  assert.equal(await has('.ocr-dialog'), false)
  await byName('识别文字')
  await recognized()
  assert.equal(await js('document.querySelectorAll(".ocr-mark").length'), value.boxes.length)
  await click('.ocr-mark')
  await byName('复制选中')
  await until(() => copied === '项目周报', 'copy selected text')
  await byName('复制全文')
  await until(() => copied === value.text, 'copy full text')
  // Draw from the bottom-right back to the top-left after zooming in.
  // All input is sent only to the test window's own renderer.
  await click('.ocr-region')
  await until(() => has('.ocr-hint'), 'region hint')
  await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}))')
  await until(async () => !(await has('.ocr-hint')), 'cancel selection without closing preview')
  await click('[aria-label="放大原图"]')
  await click('.ocr-region')
  const page = await js(
    '(()=>{const p=document.querySelector(".ocr-page"),r=p.getBoundingClientRect();return [r.left,r.top,r.width/680,r.height/360]})()'
  )
  const send = (type, x, y) =>
    win.webContents.sendInputEvent({
      type,
      x: Math.round(page[0] + x * page[2]),
      y: Math.round(page[1] + y * page[3]),
      button: 'left',
      clickCount: 1,
      modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [],
    })
  send('mouseDown', 336, 149)
  await wait(50)
  send('mouseMove', 21, 94)
  await until(() => has('.ocr-frame'), 'rubber band')
  send('mouseUp', 21, 94)
  await until(() => has('.ocr-full'), 'region result')
  const cropped = await js('document.querySelector(".ocr-result textarea").value')
  assert.equal(norm(cropped), '会议时间2026-12-2614:30')
  const top = await js('parseFloat(document.querySelector(".ocr-mark").style.top)')
  assert.ok(top > 23 && top < 40, 'region marks map to the original')
  await click('[aria-label="适应宽度"]')
  await click('.ocr-full')
  await recognized()
  await byName('关闭')
  assert.equal(await has('dialog'), false)
  // Exercise the file input separately from Electron's clipboard PNGs.
  await js(`(async () => {
    const input = document.querySelector('.history-actions input[type=file]')
    const bitmap = await createImageBitmap(await (await fetch(${JSON.stringify(image)})).blob())
    const c = document.createElement('canvas')
    c.width = bitmap.width
    c.height = bitmap.height
    c.getContext('2d').drawImage(bitmap, 0, 0)
    bitmap.close()
    const jpeg = await new Promise(resolve => c.toBlob(resolve, 'image/jpeg', 0.98))
    const transfer = new DataTransfer()
    transfer.items.add(new File([jpeg], 'sample.jpg', {type: jpeg.type}))
    input.files = transfer.files
    input.dispatchEvent(new Event('change', {bubbles: true}))
  })()`)
  await recognized()
  await byName('关闭')
  await click('.nav-item:nth-child(2)')
  await byName('智能识别')
  const paste = async () => js(`(async () => {
    const target = document.querySelector('.parse-panel textarea')
    const blob = await (await fetch(${JSON.stringify(image)})).blob()
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], 'report.png', {type:'image/png'}))
    target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })()`)
  await paste()
  await until(() => has('.ocr-sheet progress'), 'pasted PNG')
  await byName('取消')
  await byName('关闭')
  assert.equal(await js('document.querySelector(".parse-panel textarea").value'), '')
  await byName('识别剪贴板图片')
  await recognized()
  await js(`(() => {
    const editor = document.querySelector('.ocr-result textarea')
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    set.call(editor, editor.value.replace('项目周报', '研发周报'))
    editor.dispatchEvent(new Event('input', {bubbles: true}))
  })()`)
  await byName('填入日程文本')
  assert.equal(
    await js('document.querySelector(".parse-panel textarea").value'),
    value.text.replace('项目周报', '研发周报')
  )
  await byName('识别并填入')
  await until(() => has('form.schedule-form'), 'schedule draft')
  assert.equal(await js('document.querySelector("form input[type=text]").value'), '研发周报')
  assert.deepEqual(
    await js('Array.from(document.querySelectorAll(".number-picker input"), e=>Number(e.value))'),
    [2026, 12, 26, 14, 30]
  )
  assert.equal(await schedules(), before)
  console.log('OCR OK: mixed text, clipboard, selection, zoom, region, JPEG, paste, cancel, edit, unsaved schedule')
}
app.whenReady().then(check).then(() => finish(0), (err) => {
  console.error(err)
  finish(1)
})
function finish(code) {
  ocr?.stopOcr()
  win?.destroy()
  app.exit(code)
}
process.on('exit', () => {
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 }) } catch {}
})
