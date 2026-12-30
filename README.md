# 程序员百宝箱

基于 React、TypeScript、Vite 和 Tailwind CSS 的浏览器工具箱。当前提供 8 个分类、13 个 Studio 和 84 个工具标签，涵盖数据格式、文本编码、网络请求、前端样式、文件媒体、安全密钥、时间生成器及 3D/CAD。

[工具目录](docs/tool-catalog.md)列出了每个工具的地址、成熟度、联网与保存范围、处理上限、验收样例和相关测试。搜索可以直接定位子工具。逐页功能、优化和删除依据见[功能审查记录](docs/feature-audit.md)。

## 本地运行

需要 Node.js 22.13 或以上、npm。

```bash
npm ci
npm run dev
```

开发服务默认地址为 `http://localhost:3000`。安装后会从锁定的 npm 依赖生成本地运行时文件，并检查资源清单。无需配置 AI API Key；当前版本不提供 AI 助手。

## 验证和构建

```bash
npx playwright install chromium # 首次运行浏览器测试时安装
npm run verify          # 严格类型、Lint、目录/文档/资源检查、单测、审计、构建预算与生产 E2E
npm run build
npm run preview        # 预览 dist
npm run catalog:generate # 修改 Studio 后重新生成搜索与文档目录
npm run assets:prepare # 修改运行时依赖后重新生成文件和 SHA-256 清单
```

`verify` 汇总各项检查，任一失败都会以非零状态退出。审计失败时仍会执行构建和浏览器测试。若构建失败，会阻止依赖本次产物的体积检查和浏览器测试，避免误用旧文件。

E2E 使用独立端口 4173 的生产预览，固定中文环境，覆盖语言切换、真实文件、任务取消和数据保留。除外壳 240 KB gzip 上限外，还会按实际请求检查[七个工具的首次加载体积](tests/e2e/route-budgets.spec.ts)。英文全目录检查包含在 E2E 中，也可对已启动的站点单独运行。

```bash
CHECK_I18N_APP_URL=http://127.0.0.1:4173 npm run check:i18n:visible
```

## 查找与切换工具

首页 `/` 列出全部工具，紧凑视图适合按分类浏览，详细视图会显示用途。浏览器后退会恢复当前目录的滚动位置。工具页里，把鼠标移到侧栏分类上，或用键盘聚焦分类后按 `→`，可以预览该分类并直接打开工具。按 `←` 或 `Esc` 收起预览。

- 按 `Ctrl+K`（macOS 使用 `⌘K`）聚焦搜索。在编辑框外也可以按 `/`。输入中文名、英文名、格式、常见缩写或用途，用 `↑` 和 `↓` 选中结果，按 `Enter` 打开，按 `Ctrl+Enter` 或 `⌘Enter` 在新标签页打开，按 `Esc` 返回原处。
- 搜索“二维码识别”“PDF 转 PNG”“表情包拆分”“PNG 转 SVG”或“CSS 渐变”可直达相应操作。点击工具页顶部的当前工具名，可以只搜索这个工作室。
- 星标收藏保存在本机浏览器，在同源标签页之间同步。最近使用仅在当前标签页保存最近 12 个工具，可随时清空。两份列表只记录工具标识，不记录搜索词、完整网址、输入或文件。

工具查找与可用性回归见[搜索匹配](components/tools/__tests__/toolSearch.test.ts)、[导航与键盘](tests/e2e/tool-discovery.spec.ts)、[全目录逐页检查](tests/e2e/tool-usability.spec.ts)和[结果交互](tests/e2e/tool-results.spec.ts)。

## iPhone 视频下载快捷指令

1. 在工具箱里搜索“快捷指令”，或打开 `/tools/image-media-studio?panel=shortcut#video-download`。在 iPhone 上下载文件，也可以在电脑上复制下载链接发到手机。
2. 在“文件”中打开下载的 `.shortcut` 文件，添加“视频下载解析器”。已经安装的版本不会自动更新，导入新版时请选择“替换”。
3. 从 Safari 或其他 App 的分享菜单运行，也可以直接运行后粘贴分享文字。按提示允许联网和添加到相册。若视频保留了原拍摄日期，可在“照片”的图库中选择“按最近添加排序”。

MP4、MOV 和 M4V 直链由设备直接下载。分享网页时，快捷指令会将提取出的第一个链接发送到 `https://api-dev.sopace.top/api/extract`，不读取网页工具中配置的私有端点和令牌。仅分享你有权下载的公开内容。链接失效、登录限制、播放列表、分轨资源或设备不支持的编码都可能导致无法保存。

修改[快捷指令流程](scripts/video-shortcut.mjs)后，在装有“快捷指令”的 macOS 上运行 `npm run build:shortcut`，一起提交 [签名文件](public/shortcuts/video-catch-default-worker.shortcut) 和 [版本清单](src/video-shortcut.json)。`npm run verify` 会检查流程参数、文件摘要与网页下载。发布前还应在 iOS 上实际分享视频页面、粘贴直链并确认相册里的文件可以播放。

## 路由

```text
/?category=data
/?view=favorites
/?view=recent
/tools/data-format-studio#json
/tools/file-document-studio#pdf
/tools/file-document-studio?panel=toImage#pdf
/tools/generator-utility-studio?panel=decode#qrcode
/tools/image-media-studio#animation-frame
/tools/cad-geometry-studio#smart-geometry
```

支持浏览器前进/后退和标签深链。已有旧工作室和单工具地址兼容跳转到当前入口；新增链接请使用工具目录里的地址。无效工具地址回退到默认工具，非法 URL 编码不会使应用崩溃。

## 在工具间传递 JSON

在 HTTP 的 JSON 响应或 JSON 格式化结果旁选择“用其他工具打开”，可以继续格式化、校验 Schema、对比左右两版或生成代码。目标页会显示来源和版本，确认后才会替换输入。取消或离开目标页会丢弃待接收内容。

传递使用当前标签页内的一次性副本，正文上限为 1 MB（UTF-8）。请求头和请求配置不会随响应传递，正文不会写入地址、浏览器历史或剪贴板，也不会自动发送请求。来自 HTTP 或敏感暂存的内容仅在当前标签页保留，刷新后清除。

## 数据和资源边界

- 草稿在当前标签页内存中保留，刷新后清除。按 JSON 序列化后的 UTF-8 字节计，单项最多 1 MB，合计最多 8 MB、300 项。单项超限时会提示并移除该项旧版，总量超限时先淘汰最早写入的草稿。文件、Canvas、模型和 Worker 不进入草稿。
- 暂存箱把普通条目的索引与正文写入同一笔 IndexedDB 事务，其他标签页收到变更通知后重新读取。写入失败时，仅小于 100,000 字节的普通文本可降级到逐条保存的 localStorage。请另行备份需要长期保留的文件。
- 敏感暂存只放在当前标签页内存，刷新后清除。JSON 格式化、CSV、YAML 和 Markdown 载入敏感条目后，再次暂存的结果继承相同范围。升级旧库时清理已标为敏感的记录，尝试找回只剩正文的普通条目。
- 文件读取、转换和密钥计算不会主动上传到业务后端。HTTP/WebSocket/IP 查询和视频解析是联网工具，会向所选目标或 Worker 发送请求。
- PDF、SQLite、OpenPGP、国密、图片压缩 Worker、密码强度、GIF、Lottie 和 MediaPipe WASM 随站点部署。经典脚本和 WASM 通过资源清单校验 SHA-256；PDF ES 模块及其 worker 在构建阶段检查，不宣称浏览器动态 import 自带完整性校验。
- NuGet CMS/X.509 解析使用随构建按需加载的 PKIjs/ASN1js，指纹由浏览器 WebCrypto 计算；不依赖 node-forge 或外部 CDN。证书信息和签名者标记不代表签名、信任链、时间戳或吊销状态验证。
- 人脸模型和首饰字体仍需要外部资源；人脸模型失败可手动裁剪。浏览器缓存不可用时，本站运行时仍可直接加载。
- 视频解析默认提供 sopace 公共 Worker，也支持自有 Worker。它改善部分 CORS 抓取限制，不绕过登录、DRM、地区或平台权限限制。自有 Worker 配置见 [workers/README.md](workers/README.md)。

## 计算边界

- JSON 美化和压缩只调整字符串外的空白，保留原始数字、转义和键顺序，最多 100 层、1,600 万个输出代码单元。结构对比和补丁保留大整数。需要原生数值的 Schema、代码生成和 JSON 转 YAML 遇到无法保持数值的转换会报错。
- JSON 转 CSV 支持平面对象数组与二维数组，最多 100 万个数据单元格。字段取各行并集，缺失值与 null 都输出为空。CSV 读回时字段按字符串处理，重名表头或与表头列数不符会报错。XML 转 JSON 会合并同名节点，混合内容的顺序可能改变。
- 文本对比在可取消的 Worker 中执行，双侧合计最多 1 MB（UTF-8），每侧最多 2 万行。裁去相同前后缀后，行对比矩阵超过 200 万格时改用简化对比并提示。
- JSON Schema 使用严格 draft-07 校验，未知关键字、其他不支持的规范及不满足的约束会报告错误；支持标准格式校验。生成结果是样本推导，不代表完整业务规则。生成与校验均在 Worker 中运行，预算 2.5 秒、合计 2 MB 输入。
- 正则测试在 Worker 中执行，单次计算预算 1.5 秒，最多 1 MB 文本、10 KB 表达式和 1,000 个匹配。
- SQLite 在独立 Worker 中运行，单任务 10 秒，数据库 64 MB，结果最多 1,000 行/2 MB。失败或取消不会替换上次成功的数据库快照。离开工具会释放数据库，请提前导出。返回后只恢复编辑框中的 SQL，需手动执行。
- PDF 每批最多 120 页。动画源文件最多 64 MiB、500 帧，单帧最多 16,777,216 像素，累计最多 1.6 亿像素。打包前的 PNG 合计最多 128 MiB。APNG/WebP 依赖浏览器 WebCodecs ImageDecoder。
- STL 壁厚为采样估算，CSG/Voronoi 为实验级几何处理；导出后应继续复核尺寸、拓扑和可制造性。

## 部署

将 `dist/` 部署到支持 SPA fallback 的静态服务器。Vercel 配置已包含路由回退。构建时不要排除 `public/vendor` 的生成步骤；最终站点必须包含这些运行时资源和许可证声明。

## 维护约定

- 注册 Studio 时为每个工具显式声明 `stage`，并在[验收记录](components/tools/studios/tool-contracts.yml)按 `studioId#tabId` 填写输入输出、联网与保存范围、上限、常规样例、边界样例和核对方法。
- `supported` 工具还需提供 `proof`，格式为 `e2e#文件名#测试标题前缀` 或 `unit#文件名#测试标题前缀`。省略文件后缀，标题前缀在文件内须唯一。修改定义、验收记录或所引用测试的位置后运行 `npm run catalog:generate`，并提交生成的搜索目录和文档。
- 计算逻辑优先放入可测试的领域模块；不可预测的计算放进可取消的 Worker。共享存储、资源加载、草稿和任务执行位于 `components/tools/shared`。
- 国际化在 React 渲染阶段处理界面字符串，不遍历或改写用户数据、编辑器内容和 DOM。新增界面文字需同时补充英文翻译。
- 依赖审计明确使用官方 npm 审计端点；不以镜像源缺少审计接口当成检查通过。
