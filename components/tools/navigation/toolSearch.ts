import { translateText } from '../../../src/i18n/messages';
import catalog from '../../../src/tool-catalog.json';
import { TOOLS } from '../registry';
import type { ToolPage } from '../shared/toolNavigation';
import { modesFor, type ToolMode } from './toolModes';

// Search terms describe the task or the format people may know before they
// know a tool's name. Keep both languages searchable in either locale.
const aliases: Record<string, string> = {
  json: 'JSON美化 json压缩 格式化JSON jsonformatter prettyprint jsonminify jsongeshihua',
  json2ts: 'json转ts json转typescript json转go json转java json转rust json转sql json转pydantic interface 类型生成',
  'json-schema': 'JSON校验 JSON验证 校验JSON 验证JSON schema校验 验证规则 validator',
  xml: 'XML美化 XML压缩 XML转JSON XML格式化',
  yaml: 'yml yaml转json json转yaml',
  csv: 'csv转json json转csv 表格 分隔符',
  'json-diff': 'JSON对比 JSON比较 比较JSON jsonpatch JSON差异 JSON合并 补丁 jsonduibi',
  'sql-format': 'SQL美化 SQL压缩 格式化SQL sqlformatter',
  'sqlite-sandbox': 'sql查询 SQL执行 运行SQL 本地数据库 sqlite3',
  case: '驼峰命名 下划线命名 camelcase snakecase pascalcase daxiaoxie',
  'text-manip': '文本去重 按行去重 排序 清理 空行 全角 半角 unique sort quchong',
  stats: '字符统计 字数统计 行数 字节数 字数 wordcount zishu',
  diff: '文本差异 文字对比 比较文本 文件比较 textdiff duibi',
  regex: '正则表达式 正则匹配 regexp regularexpression zhengze zz',
  markdown: 'md预览 md转html markdown转html md',
  'html-markdown': 'html转md html2md',
  'html-format': 'html美化 html压缩',
  base64: 'b64 base64编码 base64解码 文本转base64 base64decode',
  'image-base64': '图片转base64 base64图片 图片编码 图像编码 datauri',
  'file-base64': '文件转base64 datauri',
  url: 'URL编码 URL解码 URL转义 URI编码 urldecode urlencode urlencoder encodeuricomponent 百分号编码',
  urlparser: 'URL解析 链接解析 参数提取 querystring',
  escape: '转义字符 html实体 unicode转义 反转义',
  'unicode-inspector': 'unicodecharacterinspector 字符检查 emoji码点 unicode码点',
  'hex-viewer': 'hexviewer 文件头 魔数 十六进制查看',
  'hex-text': 'hex解码 十六进制转文本 字节转字符串',
  http: 'curl postman 请求调试 api测试 接口测试 接口调试 post get 表单 mock请求',
  'websocket-sse': 'ws wss sse 长连接 websocket调试',
  useragent: 'ua解析 useragent',
  ping: '延迟 网络测试',
  ip: '查ip 公网ip 本机ip',
  device: '设备信息 屏幕分辨率 浏览器信息',
  'github-repos': 'github仓库 release',
  'repo-folder-download': 'github下载 下载文件夹 huggingface',
  'nuget-deps': 'dotnet csharp',
  'pypi-deps': 'pip python依赖',
  'rust-deps': 'cargo crates',
  'nuget-signature': 'nupkg签名',
  pxrem: 'px转rem rem转px 像素',
  color: '取色 颜色选择器 hex转rgb rgb转hex 调色 颜色转换 yanse',
  'css-generator': 'boxshadow 阴影生成 css阴影',
  'svg-css': 'svg转css css背景图',
  'svg-optimizer': 'SVG压缩 优化svg svgo',
  'svg-react': 'svg转tsx svg转jsx',
  'html-jsx': 'html转react',
  pdf: '合并PDF PDF合并 PDF旋转 PDF拆分 拆分PDF pdfmerge pdfsplit splitpdf',
  'file-info': '文件大小 文件哈希 文件校验 文件信息',
  filename: '提取文件名 路径 basename',
  mime: 'contenttype mimetype 后缀名 扩展名',
  image: 'imagecompression compressimage imagecompressor convertimage 图片转换 图片压缩 图片转格式 图片格式转换 压缩图片 缩放 jpg jpeg png webp tpys tupianyasuo',
  'background-removal': '抠图 背景去除 去背景 去背 透明背景 koutu',
  'image-colors': '图片取色 取色器 提取色板',
  'image-watermark': '添加水印 图片加水印 shuiyin',
  'visual-centroid': '图片中心 重心',
  'perler-beads': '拼豆图纸 pindou',
  headshot: '证件照 头像裁剪 人像裁剪',
  'animation-frame': '动图拆帧 逐帧 GIF拆分 gif apng webp lottie 抽帧',
  'video-download': '视频下载 下载视频 视频下载器 视频解析 m3u8 hls',
  jwt: 'JWT解码 token解析 JSONWebToken',
  hash: 'MD5 SHA1 SHA256 SHA512 哈希 摘要 散列',
  hmac: '消息认证码 HMACSHA256',
  password: '随机密码 强密码 生成密码 密码生成器 mima',
  'basic-auth': 'basic认证 基础认证 authorization',
  'cert-parser': 'x509 SSL证书 PEM证书',
  'asymmetric-key': 'JWK DER密钥 PEM转换',
  'pgp-keymaster': 'OpenPGP GnuPG',
  'sm-crypto': 'SM2 SM3 SM4 国密',
  uuid: 'guid 唯一标识 uuidv4',
  'random-str': '随机字符 nanoid 随机文本',
  'random-number': '随机数字 随机整数 随机数 suijishu',
  lorem: 'loremipsum 假数据 mock数据 测试数据 占位文本',
  'rmb-uppercase': '金额大写 数字转大写 钱 人民币大写 rmb',
  qrcode: '二维码 生成二维码 二维码生成器 qrcodegenerator qr wifi ewm erweima',
  'unix-time-studio': 'timeandtimezone timezonestudio timetimezonestudio 时间与时区工作室 时间戳 时间戳转换 unix 时间转换 日期计算 时区转换 世界时钟 timestamp unixtime sjc shijianchuo',
  cron: '定时任务 调度 表达式生成 crontab',
  chmod: '文件权限 权限计算 linux权限',
  arithmancy: '数字命理 数字占卜',
  'stl-repair': 'stl修复 模型简化 壁厚',
  'stl-voronoi': 'stl镂空 蜂窝',
  '3d-csg': 'csg solidbooleanoperations 布尔运算 并集 差集 交集',
  jewelry: '文字首饰 首饰设计 DXF',
  'smart-geometry': '几何画板 作图',
};

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const english = (s: string) => translateText(s, 'en-US');

export function buildIndex() {
  return catalog.map(page => {
    const studio = TOOLS.find(item => item.id === page.studioId)!;
    const modes = modesFor(page.id).map(mode => ({
      mode,
      terms: [mode.label, english(mode.label), ...mode.aliases.split(' ')].map(normalize),
    }));
    return {
      page,
      studio,
      modes,
      names: [page.id, page.name, english(page.name)].map(normalize),
      tags: (aliases[page.id] || '').split(' ').map(normalize),
      details: [page.description, english(page.description)].map(normalize),
      group: [studio.name, studio.category, english(studio.name), english(studio.category)].map(normalize),
      studioId: normalize(studio.id),
    };
  });
}

export type SearchIndex = ReturnType<typeof buildIndex>;
export interface SearchResult { page: ToolPage; mode?: ToolMode; }

function matches(index: SearchIndex, query: string): SearchResult[] {
  const key = normalize(query);
  if (!key) return [];
  const words = query.normalize('NFKC').toLowerCase().match(/[a-z0-9]+|[\p{Script=Han}]+/gu) ?? [];
  const parts = [...new Set(words.filter(word => !['to', '转', '转换为'].includes(word)).map(normalize).filter(Boolean))];
  const hits: (SearchResult & { score: number })[] = [];
  const groups: SearchResult[] = [];
  for (const { page, names, tags, details, group, studioId, modes } of index) {
    const mode = modes.find(choice => choice.terms.includes(key))?.mode;
    let score =
      mode ? 105 :
      names.includes(key) ? 100 :
      tags.includes(key) ? 90 :
      names.some(name => name.startsWith(key)) ? 80 :
      names.some(name => name.includes(key)) ? 70 :
      tags.some(tag => tag.includes(key)) ? 60 :
      modes.some(choice => choice.terms.some(term => term.includes(key))) ? 55 :
      details.some(text => text.includes(key)) ? 50 : 0;
    if (!score && parts.length > 1) {
      const fields = [...names, ...tags, ...details];
      if (parts.every(part => fields.some(text => text.includes(part)))) {
        score = 40 + parts.filter(part => names.includes(part) || tags.includes(part)).length / parts.length;
      }
    }
    if (group.includes(key) || studioId === key) score = Math.max(score, 65);
    if (score) hits.push({ page, score, mode });
    // A search for a studio can show all its tools, without flooding a more
    // specific query like "MIME" with unrelated siblings.
    else if (group.some(text => text.includes(key))) groups.push({ page });
  }
  return hits.length ? hits.sort((a, b) => b.score - a.score) : groups;
}

export function searchTools(index: SearchIndex, query: string): SearchResult[] {
  const results = matches(index, query);
  if (results.length) return results;
  const shorter = query.trim().replace(/(?:工具|转换器|生成器|查询器|tool)$/iu, '');
  return shorter && shorter !== query.trim() ? matches(index, shorter) : results;
}
