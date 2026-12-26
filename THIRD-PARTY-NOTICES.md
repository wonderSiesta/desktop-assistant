# 第三方组件说明

## 本机文字识别

识别引擎、校对界面及相关测试改编自 [Little Tools 桌面助手](https://github.com/YiFanSenSei/Little-Tools/tree/2f4a681dcba2d76a01014b4ed35e2ffe9136a0b7/tools/desktop-assistant/overlay) 中的原创 OCR 代码，保留其 [MIT 许可](licenses/little-tools-MIT.txt)。该许可只适用于对应代码。

- [PP-OCRv6 Small](https://github.com/PaddlePaddle/PaddleOCR) 的[文字检测](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx)、[文字识别](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx)及对应字典通过 [@img-text-selection/model-ppocrv6-small 1.1.0](https://www.npmjs.com/package/@img-text-selection/model-ppocrv6-small) 安装。模型和字典按原文件打包，首次加载核验 SHA-256。包声明 Apache-2.0，随文件保留 LICENSE。
- 推理使用 [ONNX Runtime 1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1) 的 Node.js 和 Common 模块，随应用附带 [MIT 许可](licenses/onnxruntime-MIT.txt)。本机识别进程在加载推理库前设置 `ORT_DISABLE_TELEMETRY=1`，详见[运行库说明](https://github.com/microsoft/onnxruntime/blob/main/docs/Privacy.md)。
- 图片解码使用 [pngjs 7.0.0](https://github.com/pngjs/pngjs)，随文件保留 MIT 许可。打包时模型、解码器及本机运行库位于 `resources/local-ocr/`。本仓库通过 npm 锁定模型版本，不包含模型二进制文件。
