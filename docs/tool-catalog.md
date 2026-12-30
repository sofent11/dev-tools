# 工具目录

由工作室定义和 [验收记录](../components/tools/studios/tool-contracts.yml) 自动生成。修改后运行 `npm run catalog:generate`。

已支持的工具需要常规样例、边界样例、结果核对方法和至少一项相关自动化测试。测试链接指向具体用例，未覆盖的样例仍需人工核对。实验性工具的结果需要额外复核。

联网范围指工具对外部服务的访问，不含加载站点自身资源。保存范围描述输入和结果的主要去向，不含用户主动下载或复制。普通暂存会写入本机，敏感输入派生的暂存仅在当前标签页保留至刷新。具体规则见 [README](../README.md)。

## data-format-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| JSON 格式化 | /tools/data-format-studio#json | supported | JSON 文本 → 美化或压缩后的 JSON | 本地 | 按需暂存 | 保留数字与重复键原文，排版限制 100 层 |
| JSON 转代码 | /tools/data-format-studio#json2ts | supported | JSON 样例与目标语言 → 类型或表定义 | 本地 | 标签页草稿 | 六种目标，最多 100 万代码单元 |
| JSON Schema | /tools/data-format-studio#json-schema | supported | JSON 与 Schema → 规则或校验问题 | 本地 | 标签页草稿 | draft-07，2.5 秒，合计 200 万代码单元 |
| XML 工具 | /tools/data-format-studio#xml | supported | XML → 排版、压缩或 JSON | 本地 | 标签页草稿 | 最多 1,048,576 代码单元，转对象可能合并同名节点 |
| YAML ↔ JSON | /tools/data-format-studio#yaml | supported | YAML 或 JSON → JSON 或 YAML | 本地 | 按需暂存 | YAML 转 JSON 限 1 万值和 100 层 |
| CSV ↔ JSON | /tools/data-format-studio#csv | supported | CSV 或 JSON 表格 → JSON 或 CSV | 本地 | 按需暂存 | 平面记录或二维数组，导出最多 100 万单元格 |
| JSON 结构化对比 | /tools/data-format-studio#json-diff | supported | 左右两份 JSON → 差异树与 JSON Patch | 本地 | 标签页草稿 | 每份 1 万值、100 层，合计 200 万代码单元 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| JSON 格式化 | 带转义引号的对象 | 订单号 9007199254740993 | 压缩后逐字核对原始数字、字段顺序和转义 | [浏览器](../tests/e2e/data-fidelity.spec.ts#L10) |
| JSON 转代码 | 含布尔值的订单对象 | 不能精确转为原生数值的 ID | 检查生成的字段类型，精度不足时应拒绝 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L69) |
| JSON Schema | 最低值 10，输入 20 | 校验期间改成 3 | 旧结论立即失效，重验必须报错 | [浏览器](../tests/e2e/draft-consistency.spec.ts#L85) |
| XML 工具 | 含属性和命名空间 | 交错同名节点、前导零和混合文本 | 复读节点顺序及文本中的空白 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L40) |
| YAML ↔ JSON | 含布尔值和字符串的映射 | 高精度小数与非有限值 | 逐字核对小数，拒绝无法保真的转换 | [单元](../components/tools/__tests__/dataFidelity.test.ts#L52) |
| CSV ↔ JSON | 第二行新增列 | 重复列名、嵌套对象 | 按各行字段并集核对表头和单元格 | [浏览器](../tests/e2e/data-fidelity.spec.ts#L39) |
| JSON 结构化对比 | 对象键新增和修改 | 数组连续删除两个元素 | 独立应用补丁后对照目标 JSON | [单元](../components/tools/__tests__/dataTools.test.ts#L12) |

## repo-dependency-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| GitHub 仓库浏览器 | /tools/repo-dependency-studio#github-repos | supported | GitHub 用户或组织名 → 仓库与 Release 信息 | 请求外部服务 | 本机缓存 | 受 API 权限、速率和分页限制 |
| GitHub 组织关联研究 | /tools/repo-dependency-studio#github-org-research | supported | 组织与检索词 → 候选组织和关联线索 | 请求外部服务 | 本机缓存 | 只含可见数据，结果不证明所有权 |
| 仓库文件夹下载 | /tools/repo-dependency-studio#repo-folder-download | supported | GitHub 或 Hugging Face 目录 → 文件树与所选文件 | 请求外部服务 | 页面内存 | 受权限、CORS 和浏览器内存限制 |
| NuGet 依赖树 | /tools/repo-dependency-studio#nuget-deps | supported | NuGet 包名 → 框架分组与依赖声明 | 请求外部服务 | 页面内存 | 4 层、250 节点预算，未做安装解析 |
| PyPI 依赖树 | /tools/repo-dependency-studio#pypi-deps | supported | PyPI 包名与 extras → 依赖声明与仓库最新版本 | 请求外部服务 | 页面内存 | 4 层、250 节点预算，环境标记未完整求值 |
| Rust Crate 依赖树 | /tools/repo-dependency-studio#rust-deps | supported | crate 名称与深度 → 普通依赖与版本要求 | 请求外部服务 | 页面内存 | 0–4 层，250 节点预算，未做 Cargo 解析 |
| NuGet 签名检查 | /tools/repo-dependency-studio#nuget-signature | supported | 包名与版本 → 签名及证书元数据 | 请求外部服务 | 页面内存 | 只读取元数据，不判定证书信任 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| GitHub 仓库浏览器 | 两个公开仓库 | 缓存写入不可用 | 对照拦截响应的仓库名和发布资产 | [浏览器](../tests/e2e/repository-cad-media-audit.spec.ts#L106) |
| GitHub 组织关联研究 | 两份合成组织记录 | 一个候选没有关联标记 | 按夹具核对筛选后的可见行数 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L11) |
| 仓库文件夹下载 | 同目录两个文件 | 仅选中一个子文件 | 核对父目录部分选中及合计大小 | [单元](../components/tools/__tests__/browserBasedToolsCore.test.ts#L123) |
| NuGet 依赖树 | 同名包的两个目标框架 | 仅给排他上界 | 分别核对原始范围、最新和读取版本 | [浏览器](../tests/e2e/dependency-requirements.spec.ts#L29) |
| PyPI 依赖树 | 直接依赖固定版本 | 同包多条冲突声明 | 树和列表均须保留每条声明及条件 | [浏览器](../tests/e2e/dependency-requirements.spec.ts#L9) |
| Rust Crate 依赖树 | 普通依赖 | 可选目标平台与开发依赖 | 核对版本范围、目标和 optional 标记 | [浏览器](../tests/e2e/dependency-requirements.spec.ts#L53) |
| NuGet 签名检查 | 含签名的归档 | 截断的签名 | 同本地证书夹具核对签名者和指纹 | [浏览器](../tests/e2e/repository-cad-media-audit.spec.ts#L130) |

## sql-database-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| SQL 格式化 | /tools/sql-database-studio#sql-format | supported | SQL 与方言 → 排版或压缩文本 | 本地 | 标签页草稿 | 按所选方言处理，压缩保护字面量和行注释 |
| SQLite WASM 沙箱 | /tools/sql-database-studio#sqlite-sandbox | supported | SQLite 文件与 SQL → 结果表和数据库快照 | 本地 | 标签页草稿 | 10 秒、库 64 MiB、结果 1000 行或 2 MB，仅保留 SQL 草稿 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| SQL 格式化 | 两条查询语句 | 字符串双空格和行尾注释 | 用测试库分别运行并逐结果集比较 | [单元](../components/tools/__tests__/sqliteEngine.test.ts#L9) |
| SQLite WASM 沙箱 | 建表后插入一行 | 执行中取消，切换后返回 | 重开导出数据库核对行数，恢复草稿不执行 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L105) |

## text-markup-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| 大小写转换 | /tools/text-markup-studio#case | supported | 多行标识符 → 指定命名风格 | 本地 | 标签页草稿 | 按行转换，缩写按词拆分 |
| 文本处理 | /tools/text-markup-studio#text-manip | supported | 多行文本与操作 → 清理或排序后的文本 | 本地 | 标签页草稿 | 去重与排序按行执行 |
| Slug 生成 | /tools/text-markup-studio#slug | supported | 标题与前缀 → URL slug | 本地 | 标签页草稿 | 可选保留 Unicode |
| 文本统计 | /tools/text-markup-studio#stats | supported | 文本 → 字符与字节统计 | 本地 | 标签页草稿 | 分别统计 UTF-16、码点和 UTF-8 |
| 正则测试 | /tools/text-markup-studio#regex | supported | 表达式、标记和文本 → 捕获与位置 | 本地 | 标签页草稿 | 1.5 秒，1000 个匹配，文本 1 MB，表达式 10 KB |
| 文本对比 | /tools/text-markup-studio#diff | supported | 两份文本 → 行和词级差异 | 本地 | 标签页草稿 | 合计 1 MB，每侧 2 万行，矩阵超过 200 万格时简化 |
| Markdown 预览 | /tools/text-markup-studio#markdown | supported | Markdown → 预览或 HTML | 按需联网 | 按需暂存 | 预览会清理标记，外链资源由浏览器策略决定 |
| HTML 转 Markdown | /tools/text-markup-studio#html-markdown | supported | HTML 与选项 → Markdown | 本地 | 标签页草稿 | 无法完整保留样式与脚本行为 |
| HTML 格式化/压缩器 | /tools/text-markup-studio#html-format | supported | HTML → 排版或压缩文本 | 本地 | 标签页草稿 | 仅处理文本格式 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| 大小写转换 | HTTPResponse | 混合大小写与空行 | 逐行对照预期词序 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L118) |
| 文本处理 | 多行去重 | 空白行和全角字符 | 核对输出行数及全半角往返 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L125) |
| Slug 生成 | Hello World | 含中文和重复分隔符 | 核对连接符、前缀和保留字符 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L132) |
| 文本统计 | A中 | 含非 BMP 表情 | 用 TextEncoder 核对字节数 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L138) |
| 正则测试 | 两个捕获组 | 无效表达式与取消 | 核对原文偏移，修正后重新匹配 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L145) |
| 文本对比 | 只有末行修改 | 4000 行与主动取消 | 用差异行分别重建左右原文 | [浏览器](../tests/e2e/processing-limits.spec.ts#L17) |
| Markdown 预览 | 代码块和数学公式 | 内含非展示标签 | 核对预览与导出结构 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L161) |
| HTML 转 Markdown | 含标题的 HTML | 预格式代码空格 | 核对标题层级和代码文本 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L168) |
| HTML 格式化/压缩器 | 带两个内联元素的段落 | pre 内的连续空白 | 对照内联间距及预格式正文 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L168) |

## encoding-binary-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| Unicode 字符检查器 | /tools/encoding-binary-studio#unicode-inspector | supported | 文本、码点或名称表 → 码点和字符名 | 本地 | 标签页草稿 | 文本 1 万代码单元，名称表 8 MiB |
| Hex 字节转文本 | /tools/encoding-binary-studio#hex-text | supported | 十六进制与编码 → 解码文本 | 本地 | 标签页草稿 | 输入 1 MB，字符集取决于浏览器 |
| Base64 转换 | /tools/encoding-binary-studio#base64 | supported | UTF-8 文本或 Base64 → 编码或解码文本 | 本地 | 标签页草稿 | 文本模式，二进制文件使用独立工具 |
| 文件转 Base64 | /tools/encoding-binary-studio#file-base64 | supported | 本地文件 → Data URL 或纯 Base64 | 本地 | 页面内存 | 单文件 16 MiB，单向编码 |
| 十六进制 Hex 查看器 | /tools/encoding-binary-studio#hex-viewer | supported | 二进制文件 → 字节视图与搜索结果 | 本地 | 页面内存 | 单文件 10 MiB |
| URL 编解码 | /tools/encoding-binary-studio#url | supported | URL 参数或转义文本 → 编码或解码结果 | 本地 | 标签页草稿 | 按参数处理，不直接编码整段地址 |
| HTML/Uni 转义 | /tools/encoding-binary-studio#escape | supported | 原始或转义字符串 → 对应格式字符串 | 本地 | 按需暂存 | 按所选语法双向处理，仅独立文件的 Hex 输出可暂存 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| Unicode 字符检查器 | 中英文混排 | 含修饰符的表情序列 | 按码点核对重复次数和区块 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L206) |
| Hex 字节转文本 | UTF-8 中文字节 | 奇数个十六进制位 | 对照原文并确认错误提示 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L197) |
| Base64 转换 | 中文和表情 | 不合法的 Base64 | 反向解码并逐字符核对 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L31) |
| 文件转 Base64 | 文本文件 Hello | 切换纯载荷模式 | 解码后与原始字节逐个比较 | [浏览器](../tests/e2e/workflow-interactions.spec.ts#L61) |
| 十六进制 Hex 查看器 | UTF-8 搜索 | 同名同尺寸文件、重叠命中 | 逐偏移核对命中字节 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L188) |
| URL 编解码 | 带空格的中文 | 百分号转义不完整 | 回解核对，出错后旧结果不可复制 | [浏览器](../tests/e2e/draft-consistency.spec.ts#L114) |
| HTML/Uni 转义 | 含尖括号和与号 | 非法转义序列 | 反向转换核对字符 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L176) |

## network-diagnostics-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| HTTP 请求 | /tools/network-diagnostics-studio#http | supported | 请求配置或 cURL → HTTP 响应与请求代码 | 按需联网 | 标签页草稿 | 单次 30 秒，直接传递 JSON 最多 1 MB |
| WebSocket & SSE 沙箱 | /tools/network-diagnostics-studio#websocket-sse | supported | 端点和消息 → 收发时间线 | 按需联网 | 页面内存 | 依赖浏览器连接，本地 Mock 可离线运行 |
| Ping 延迟诊断 | /tools/network-diagnostics-studio#ping | supported | HTTP 地址与间隔 → 请求延迟和失败统计 | 请求外部服务 | 页面内存 | 最多保留 30 条采样，单次 3 秒 |
| URL 解析器 | /tools/network-diagnostics-studio#urlparser | supported | 完整 URL → 组成部分和查询参数 | 本地 | 标签页草稿 | 只解析地址，不请求目标 |
| User Agent | /tools/network-diagnostics-studio#useragent | supported | User-Agent 文本 → 浏览器和设备类别 | 本地 | 页面内存 | 只提供启发式分类 |
| IP 信息 | /tools/network-diagnostics-studio#ip | supported | 用户触发的查询 → 公网 IP 与可用位置字段 | 请求外部服务 | 页面内存 | 服务不可用时只能回退到基础 IP |
| 设备信息 | /tools/network-diagnostics-studio#device | supported | 浏览器环境 → 设备报告 | 本地 | 页面内存 | 以浏览器公开的字段为准 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| HTTP 请求 | 含长订单号的 JSON 响应 | 编辑请求、取消传递 | 检查实际发出的请求和补丁中精确 ID | [浏览器](../tests/e2e/json-transfer.spec.ts#L12) |
| WebSocket & SSE 沙箱 | 本地回显一条消息 | 断开连接 | 检查回显正文，断开后不可继续发送 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L46) |
| Ping 延迟诊断 | 拦截一次成功的 HTTP 请求 | 停止采样 | 核对请求数和停止后的数据 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L59) |
| URL 解析器 | 含编码字符的参数 | 同名参数出现两次 | 与 URLSearchParams 的全部值比较 | [浏览器](../tests/e2e/utility-interactions.spec.ts#L7) |
| User Agent | 桌面浏览器标识 | 移动设备标识 | 对照输入中的系统及移动标记 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L78) |
| IP 信息 | 成功的查询夹具 | 缺少运营商信息 | 对照服务返回的 IP 和来源 | [浏览器](../tests/e2e/reliability.spec.ts#L143) |
| 设备信息 | 默认窗口 | 调整视口尺寸 | 对比报告和实际窗口宽高 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L88) |

## frontend-style-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| PX/REM 转换 | /tools/frontend-style-studio#pxrem | supported | 根字号与长度 → PX、REM 和 CSS | 本地 | 页面内存 | 根字号必须为正有限数 |
| 颜色转换 | /tools/frontend-style-studio#color | supported | 颜色值与背景 → 色彩表示和对比度 | 本地 | 页面内存 | 按给定背景计算 |
| CSS 可视化生成器 | /tools/frontend-style-studio#css-generator | supported | 样式参数 → CSS 和预览 | 本地 | 页面内存 | 按当前样式模式生成 |
| SVG 转 CSS | /tools/frontend-style-studio#svg-css | supported | SVG 文本 → 背景或遮罩 CSS | 本地 | 页面内存 | 预览与输出用途不同 |
| SVG 智能压缩 | /tools/frontend-style-studio#svg-optimizer | supported | SVG 文本与选项 → 优化结果和清理后的预览 | 本地 | 页面内存 | 本地 SVGO，预览限制活动内容 |
| HTML 转 JSX | /tools/frontend-style-studio#html-jsx | supported | HTML 文本 → JSX | 本地 | 标签页草稿 | 事件逻辑需人工移植 |
| SVG 转 React | /tools/frontend-style-studio#svg-react | supported | SVG 和组件名 → React 组件 | 本地 | 页面内存 | 按所选 JS 或 TS 输出 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| PX/REM 转换 | 16px 根字号和 32px | 零根字号 | 反算回原长度，零值不得导出 | [浏览器](../tests/e2e/utility-interactions.spec.ts#L17) |
| 颜色转换 | 纯红色 | 纯黑与纯白 | 对照 RGB 分量及黑白对比度 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L96) |
| CSS 可视化生成器 | 阴影预设 | 切换到渐变 | 按模式核对主属性及参数 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L105) |
| SVG 转 CSS | 带文字的 SVG | 百分号、引号和连续空格 | 解码 Data URI 后逐字核对 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L114) |
| SVG 智能压缩 | 含 CSS 的图形 | 不适合预览的元素 | 核对保留样式与预览节点 | [浏览器](../tests/e2e/runtime-dependencies.spec.ts#L9) |
| HTML 转 JSX | 带行内样式的节点 | 样式 URL、特殊属性 | 核对 JSX 属性和保留的文本 | [单元](../components/tools/__tests__/utilityCoreAudit.test.ts#L33) |
| SVG 转 React | 含渐变的 SVG | 非法组件名 | 核对梯度引用与合法标识符 | [浏览器](../tests/e2e/utility-feature-audit.spec.ts#L31) |

## file-document-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| PDF 工具箱 | /tools/file-document-studio#pdf | supported | PDF 与页操作 → PDF 或逐页图片 | 本地 | 按需暂存 | 单文件 64 MiB，合并累计 128 MiB，最多 120 页 |
| 文件属性信息 | /tools/file-document-studio#file-info | supported | 本地文件 → 元数据与可选摘要 | 本地 | 页面内存 | 计算摘要时单文件 64 MiB |
| 文件名路径提取 | /tools/file-document-studio#filename | supported | 文件路径或 URL → 名称和扩展名 | 本地 | 标签页草稿 | 按行处理，不访问路径 |
| MIME 类型速查 | /tools/file-document-studio#mime | supported | 扩展名或 MIME → 匹配的类型 | 本地 | 页面内存 | 内置类型表，不读取文件内容 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| PDF 工具箱 | 重排并旋转非方形页面 | 原有 90° 旋转再右转 90° | 重新解析导出文件确认方向为 180° | [浏览器](../tests/e2e/media-feature-audit.spec.ts#L33) |
| 文件属性信息 | 两个本地文件 | 同名同尺寸不同内容 | 对照原始字节，两个摘要应不同 | [浏览器](../tests/e2e/workflow-interactions.spec.ts#L49) |
| 文件名路径提取 | 带查询的 URL | 隐藏文件和路径井号 | 区分 URL 片段与本地文件名 | [浏览器](../tests/e2e/workflow-interactions.spec.ts#L113) |
| MIME 类型速查 | 查询 svg | 未知类型 | 核对 MIME 与空结果提示 | [浏览器](../tests/e2e/utility-interactions.spec.ts#L56) |

## image-media-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| 图片压缩/转换 | /tools/image-media-studio#image | supported | 本地图片 → 压缩或转换后的文件 | 本地 | 按需暂存 | 压缩单文件 64 MiB，受可用编码器限制 |
| 色键抠图与精修 | /tools/image-media-studio#background-removal | supported | 图片、取样色与容差 → 透明背景 PNG | 本地 | 页面内存 | 色键和画笔处理 |
| 图片转 Base64 | /tools/image-media-studio#image-base64 | supported | 本地图片 → 图片 Data URL | 本地 | 按需暂存 | 单文件 16 MiB |
| 图片颜色提取 | /tools/image-media-studio#image-colors | supported | 本地图片 → 主色和色板 | 本地 | 页面内存 | 采样估算，单文件 16 MiB |
| 图片水印 | /tools/image-media-studio#image-watermark | supported | 图片与水印参数 → 合成图片 | 本地 | 按需暂存 | 单文件 16 MiB，受画布大小限制 |
| 视觉质心计算器 | /tools/image-media-studio#visual-centroid | supported | 图片和透明度阈值 → 质心与包围盒 | 本地 | 页面内存 | 按可见像素计算 |
| 拼豆图纸生成 | /tools/image-media-studio#perler-beads | supported | 图片与网格设置 → 拼豆图纸 | 本地 | 页面内存 | Worker 处理，按网格采样 |
| 大头照提取 | /tools/image-media-studio#headshot | supported | 照片和裁剪范围 → 裁剪图片 | 按需联网 | 页面内存 | 自动模式需外部模型，可手动裁剪 |
| 动画帧提取 | /tools/image-media-studio#animation-frame | supported | 动图或 Lottie → 逐帧预览、PNG 和 ZIP | 本地 | 按需暂存 | 500 帧，累计 1.6 亿像素，PNG 合计 128 MiB |
| 视频下载解析 | /tools/image-media-studio#video-download | experimental | 可访问的媒体地址 → 直链和媒体信息 | 请求外部服务 | 保存偏好 | 可保存端点、手动暂存，令牌仅在内存中 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| 图片压缩/转换 | 缩小 PNG | 处理中取消 | 重新解码检查尺寸，取消后无新输出 | [浏览器](../tests/e2e/media-feature-audit.spec.ts#L55) |
| 色键抠图与精修 | 背景色与主体分离 | 擦除后恢复 | 检查导出图像像素的透明度 | [浏览器](../tests/e2e/media-feature-audit.spec.ts#L9) |
| 图片转 Base64 | 最小 PNG 文件 | 切换输出模板 | 解码比较原文件字节 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L140) |
| 图片颜色提取 | 纯色画布 | 透明背景 | 核对主色与已知像素 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L150) |
| 图片水印 | 叠加文字 | 更改文字后导出 | 对比画布和导出像素 | [浏览器](../tests/e2e/workflow-interactions.spec.ts#L69) |
| 视觉质心计算器 | 矩形前景 | 透明背景 | 用已知矩形中心核对坐标 | [浏览器](../tests/e2e/workflow-interactions.spec.ts#L84) |
| 拼豆图纸生成 | 纯色小图 | 修改网格尺寸 | 核对网格与颜色用量 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L158) |
| 大头照提取 | 手动裁剪图片 | 模型加载失败 | 重新解码裁剪结果核对尺寸 | [浏览器](../tests/e2e/repository-cad-media-audit.spec.ts#L46) |
| 动画帧提取 | 两帧 16×12 动画 | 501 帧与超限替换 | 对照像素及 ZIP 每帧，超限保留上次结果 | [浏览器](../tests/e2e/processing-limits.spec.ts#L55) |
| 视频下载解析 | 模拟解析返回媒体信息 | 请求中取消 | 取消后旧响应不得恢复结果 | [浏览器](../tests/e2e/utility-feature-audit.spec.ts#L68) |

## security-key-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| JWT 解析 | /tools/security-key-studio#jwt | supported | 令牌与可选验证信息 → 载荷、时间和验证状态 | 本地 | 仅限本标签页 | 解析与验签分开显示 |
| Hash 生成 | /tools/security-key-studio#hash | supported | 文本 → 所选算法的摘要 | 本地 | 标签页草稿 | 浏览器内计算，仅文本草稿 |
| HMAC 计算 | /tools/security-key-studio#hmac | supported | 文本和本地测试密钥 → HMAC 值 | 本地 | 标签页草稿 | 只保留消息草稿，不保留密钥 |
| 密码生成 | /tools/security-key-studio#password | supported | 长度与字符类别 → 随机密码 | 本地 | 仅限本标签页 | 必须选择非空字符集 |
| Basic Auth 生成器 | /tools/security-key-studio#basic-auth | supported | 用户名与密码 → Basic 授权头 | 本地 | 仅限本标签页 | 只生成文本，不发请求 |
| PEM / 证书解析 | /tools/security-key-studio#cert-parser | supported | 本地 PEM 片段 → 证书或密钥参数 | 本地 | 仅限本标签页 | 仅结构解析，不检查远端信任 |
| 非对称密钥转换 | /tools/security-key-studio#asymmetric-key | supported | 测试密钥 → 转换格式和参数 | 本地 | 仅限本标签页 | 仅支持界面列出的格式，暂存仅限会话 |
| GPG / PGP 密钥中心 | /tools/security-key-studio#pgp-keymaster | supported | 本地测试消息与密钥 → OpenPGP 输出 | 本地 | 仅限本标签页 | 依赖站点本地运行库 |
| 国密算法套件 (SM2/3/4) | /tools/security-key-studio#sm-crypto | supported | 本地测试数据 → 所选国密算法结果 | 本地 | 仅限本标签页 | 依赖站点本地运行库 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| JWT 解析 | 本地测试令牌 | 更改输入后旧任务才结束 | 新输入不得继承旧验证成功 | [浏览器](../tests/e2e/utility-feature-audit.spec.ts#L103) |
| Hash 生成 | UTF-8 文本 | 包含非 ASCII 字符 | 与平台标准库输出对照 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L168) |
| HMAC 计算 | 固定测试消息 | 更改消息 | 用同一组测试数据与标准库对照 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L178) |
| 密码生成 | 正常字符集 | 无可用字符 | 检查输出长度与字符集合，空集应拒绝 | [单元](../components/tools/__tests__/securityTools.test.ts#L5) |
| Basic Auth 生成器 | 合成用户名和密码 | 含非 ASCII 字符 | 用 UTF-8 解码对照合成输入 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L188) |
| PEM / 证书解析 | 本地测试证书 | 截断的数据 | 同测试证书的已知参数核对 | [单元](../components/tools/__tests__/keyMaterialAudit.test.ts#L17) |
| 非对称密钥转换 | 本地生成的测试密钥 | 不完整的 PEM | 往返转换并对照公开参数 | [浏览器](../tests/e2e/utility-feature-audit.spec.ts#L57) |
| GPG / PGP 密钥中心 | 本地生成测试密钥 | 缺少收件人信息 | 核对输出格式与缺失输入提示 | [浏览器](../tests/e2e/reliability.spec.ts#L108) |
| 国密算法套件 (SM2/3/4) | SM3 文本摘要 | 含中文的 UTF-8 文本 | 用本地平台库复核测试消息摘要 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L195) |

## generator-utility-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| 数字占卜 | /tools/generator-utility-studio#arithmancy | supported | 姓名和日期 → 数字计算与解读 | 本地 | 页面内存 | 娱乐用途，依照页面的归约规则 |
| UUID 生成 | /tools/generator-utility-studio#uuid | supported | 生成数量 → 随机 UUID 列表 | 本地 | 页面内存 | 每批最多 100 个 |
| 随机字符串 | /tools/generator-utility-studio#random-str | supported | 长度和字母表 → 随机字符串 | 本地 | 页面内存 | 最长 1024 字符 |
| 随机数生成器 | /tools/generator-utility-studio#random-number | supported | 最小值和最大值 → 随机整数列表 | 本地 | 页面内存 | 整数范围跨度不超过 2 的 32 次方 |
| 占位与 Mock 数据 | /tools/generator-utility-studio#lorem | supported | 文本或记录模板 → 示例文本或结构化数据 | 本地 | 页面内存 | Mock 每批 1–500 条 |
| 人民币大写 | /tools/generator-utility-studio#rmb-uppercase | supported | 十进制金额文本 → 中文金额 | 本地 | 标签页草稿 | 按分舍入 |
| 二维码生成与识别 | /tools/generator-utility-studio#qrcode | supported | 文本或结构化表单 → 二维码 PNG | 本地 | 标签页草稿 | 载荷受二维码容量限制 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| 数字占卜 | 示例日期 | 保留特殊数字的分支 | 按界面规则逐步手算 | [单元](../components/tools/__tests__/arithmancyCore.test.ts#L28) |
| UUID 生成 | 批量生成 | 改为只生成一个 | 检查行数和 v4 字段格式 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L203) |
| 随机字符串 | 64 个字符 | 取消数字与特殊符号 | 检查长度及每个字符是否属于所选集合 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L216) |
| 随机数生成器 | 相同上下界 | 小数或反向区间 | 核对取值范围和拒绝分支 | [单元](../components/tools/__tests__/utilityCoreAudit.test.ts#L15) |
| 占位与 Mock 数据 | 两条模拟记录 | 字段重名或范围无效 | 解析下载文件并对照记录数 | [浏览器](../tests/e2e/utility-interactions.spec.ts#L29) |
| 人民币大写 | 123.45 | 1.005 | 核对元角分和进位结果 | [浏览器](../tests/e2e/content-feature-audit.spec.ts#L223) |
| 二维码生成与识别 | 普通文本 | 日历中不存在的日期 | 检查日期输入错误和修正后的导出 | [浏览器](../tests/e2e/utility-feature-audit.spec.ts#L18) |

## time-ops-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| 时间戳与时区转换 | /tools/time-ops-studio#unix-time-studio | supported | 日期或时间戳 → 日期表示与时间差 | 本地 | 页面内存 | 受浏览器支持的日期与时区限制 |
| Cron 表达式 | /tools/time-ops-studio#cron | supported | Cron 表达式 → 后续触发时间 | 本地 | 标签页草稿 | 五字段模式 |
| Chmod 计算 | /tools/time-ops-studio#chmod | supported | 权限勾选或预设 → 八进制和符号表示 | 本地 | 页面内存 | 仅普通读写执行位 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| 时间戳与时区转换 | 有效的秒时间戳 | 切换到毫秒单位 | 对照同一个 ISO 时间点 | [浏览器](../tests/e2e/utility-interactions.spec.ts#L41) |
| Cron 表达式 | 工作日预设 | 手动改表达式 | 对照字段与后续触发时间 | [浏览器](../tests/e2e/utility-feature-audit.spec.ts#L45) |
| Chmod 计算 | 755 | 取消所有权限 | 按 4、2、1 独立求和并核对符号位 | [浏览器](../tests/e2e/tool-acceptance.spec.ts#L213) |

## cad-geometry-studio

| 工具 | 地址 | 成熟度 | 输入 → 输出 | 联网 | 保存 | 处理边界 |
|---|---|---|---|---|---|---|
| 文字首饰定制 | /tools/cad-geometry-studio#jewelry | experimental | 文字与首饰参数 → 3D 预览与图形文件 | 按需联网 | 标签页草稿 | 字体可能联网，需复核尺寸与工艺 |
| STL 修复/降面 | /tools/cad-geometry-studio#stl-repair | experimental | STL 模型 → 清理和降面后的网格 | 本地 | 页面内存 | 采样估算，需复核制造精度 |
| STL 镂空/Voronoi | /tools/cad-geometry-studio#stl-voronoi | experimental | STL 和镂空参数 → Voronoi 网格 | 本地 | 页面内存 | 高面数计算受内存和设备限制 |
| 3D 实体布尔运算 | /tools/cad-geometry-studio#3d-csg | experimental | 两个实体和操作 → 布尔运算结果 | 本地 | 页面内存 | 需闭合网格，空结果不可导出 |
| 小学几何练习 | /tools/cad-geometry-studio#smart-geometry | experimental | 几何练习数据 → 图形和步骤 | 本地 | 页面内存 | 按练习结构和坐标范围校验 |

| 工具 | 常规样例 | 边界样例 | 结果核对方法 | 相关测试 |
|---|---|---|---|---|
| 文字首饰定制 | 带底板的文字 | 不对称轮廓 | 检查底板与文字坐标系一致 | [单元](../components/tools/__tests__/featureAuditGeometry.test.ts#L43) |
| STL 修复/降面 | 三角网格 | 退化面 | 重新读取二进制 STL 头部计数 | [单元](../components/tools/__tests__/stlRepairWorker.test.ts#L16) |
| STL 镂空/Voronoi | 小型闭合模型 | 不闭合网格 | 重新打开导出文件，复核几何完整性 | 人工核对 |
| 3D 实体布尔运算 | 两个相交实体 | 无交集的实体 | 核对结果网格和导出按钮 | [浏览器](../tests/e2e/repository-cad-media-audit.spec.ts#L95) |
| 小学几何练习 | 合法几何练习 | 无效点引用 | 对照步骤中的图形引用 | [单元](../components/tools/__tests__/featureAuditGeometry.test.ts#L60) |
