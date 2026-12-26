# Desktop Assistant

桌面助手

## 本机图片识别

- 在「日程安排 → 智能识别」粘贴截图、读取剪贴板图片或选择文件。核对结果后点「填入日程文本」，再点「识别并填入」检查标题、日期和时间。只有点「保存日程」才会创建日程。
- 在「系统工具 → 剪贴板管理」点图片下的「识别文字」，或选择「识别本地图片」。点击原图上的文字可定位到对应行，支持编辑、复制选中内容或复制全文。
- 默认用 PP-OCRv6 Small 在本机处理。小字和长截图可以放大后框选，再切到精细识别重试。黄色标记提示需要核对的行，日期、金额和相似字符仍需人工确认。
- 模型加载或推理失败时尝试 Windows 文字识别，也可手动选择。系统模式依赖已安装的 OCR 语言包。输入上限为 96 MiB、3200 万像素、单边 30000 像素，超限请先裁剪。

识别只在主动操作时启动，图片在内存中传递，不上传或另存。关闭识别窗口会取消当前任务，模型空闲约 45 秒后释放。原有剪贴板监听和本地历史记录规则不变，复制出的文字也可能进入历史记录。

## 开发与验证

本次在 Windows x64、Node.js 24 和 npm 上验证。首次安装和打包需要联网下载依赖，打包后的识别功能可离线使用。

```sh
npm ci
npm run dev
```

```sh
npm test
npm run test:ocr
npm run pack
npx --no-install electron scripts/check-ocr.cjs --packaged
```

`npm run test:ocr` 构建后在隐藏窗口中用合成图片、隔离配置和模拟剪贴板测试识别、选区和日程草稿。最后一条命令使用打包后的界面、预加载脚本和模型。如果下载 `winCodeSign` 超时，仅做本地测试时可用 `npm run pack -- --config.win.signAndEditExecutable=false` 跳过签名和图标写入。

Windows x64 的 `resources/local-ocr` 约占 95 MiB，包含独立识别进程、运行库和模型。模型随 npm 依赖安装，无须另配 Python、GPU 或 API 密钥。来源与许可见[第三方组件说明](THIRD-PARTY-NOTICES.md)。
