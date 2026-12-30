// Only these non-default panels can be addressed by a URL. The search term,
// file and editor state must never become part of the link.
export interface ToolMode {
  key: string;
  label: string;
  aliases: string;
}

const modes = new Map<string, ToolMode[]>([
  ['qrcode', [
    { key: 'decode', label: '二维码识别', aliases: '二维码解析 解析二维码 识别二维码 扫二维码 扫码 二维码解码 qrreader qrdecoder scanqr decodeqr qrscan' },
  ]],
  ['pdf', [
    { key: 'toImage', label: 'PDF 转图片', aliases: 'pdf转图 pdf转png pdf2png pdftopng pdftoimage pdf2image' },
  ]],
  ['video-download', [
    { key: 'shortcut', label: 'iPhone 快捷指令', aliases: '快捷指令 视频下载快捷指令 下载视频快捷指令 快捷指令下载视频 视频快捷指令 ios快捷指令 shortcut shortcuts iosshortcut videoshortcut videodownloadshortcut' },
  ]],
  ['image', [
    { key: 'split', label: '表情包拆分', aliases: '表情包 切图 拆分表情包 贴纸拆分 拆分贴纸 stickersplitter splitspritesheet' },
    { key: 'vectorizer', label: '图片矢量化', aliases: '矢量化 位图转svg 图片转svg png转svg jpg转svg pngtosvg jpgtosvg imagetosvg vectorizer vectorizeimage' },
  ]],
  ['css-generator', [
    { key: 'gradient', label: '渐变', aliases: 'css渐变 渐变生成 渐变色 渐变背景 cssgradient lineargradient gradientgenerator' },
    { key: 'radius', label: '圆角', aliases: 'css圆角 圆角生成 borderradius cssradius' },
    { key: 'glass', label: '毛玻璃', aliases: 'css毛玻璃 glass backdropfilter frostedglass' },
  ]],
]);

export const modesFor = (id: string) => modes.get(id) ?? [];
export const resolveMode = (id: string, key?: string | null) => modesFor(id).find(mode => mode.key === key)?.key;
