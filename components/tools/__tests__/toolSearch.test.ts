import { describe, expect, it } from 'vitest';
import { buildIndex, searchTools } from '../navigation/toolSearch';
import { translateText } from '../../../src/i18n/messages';
import catalog from '../../../src/tool-catalog.json';

const index = buildIndex();
const ids = (query: string) => searchTools(index, query).map(hit => hit.page.id);

describe('finding tools by task', () => {
  it('finds every registered page by its id and either language, without duplicates', () => {
    expect(index).toHaveLength(catalog.length);
    for (const tool of catalog) {
      for (const query of [tool.name, tool.id, translateText(tool.name, 'en-US')]) {
        const results = ids(query);
        expect(results[0], query).toBe(tool.id);
        expect(new Set(results).size).toBe(results.length);
      }
    }
  });
  const queries = {
    'json 对比': 'json-diff', 'JSON美化': 'json', 'JSON转TS': 'json2ts',
    'json 格式化': 'json', 'JSON Schema': 'json-schema', 'SQL美化': 'sql-format',
    '时间戳': 'unix-time-studio', '时间戳转换': 'unix-time-studio', sjc: 'unix-time-studio',
    'base 64': 'base64', '正则': 'regex', zhengze: 'regex', regex: 'regex', '二维码': 'qrcode',
    'qr code': 'qrcode', '图片压缩': 'image', 'png 转 jpg': 'image', 'pdf合并': 'pdf', '合并PDF': 'pdf',
    '图片转Base64': 'image-base64', 'URL解码': 'url', '去重': 'text-manip', hash: 'hash',
    'sha-256': 'hash', curl: 'http', 'JWT解码': 'jwt', 'md预览': 'markdown', '颜色转换': 'color',
    '随机密码': 'password', uuid: 'uuid', '下载视频': 'video-download',
  };
  it.each(Object.entries(queries))('ranks %s first', (query, id) => {
    expect(ids(query)[0]).toBe(id);
  });
  it('handles full width text, reversed words, common abbreviations and mixed input', () => {
    expect(ids(' ＪＳＯＮ　Ｄｉｆｆ  ')[0]).toBe('json-diff');
    expect(ids('diff text')[0]).toBe('diff');
    expect(ids('base64 图片')[0]).toBe('image-base64');
    expect(ids('时间戳 unix')[0]).toBe('unix-time-studio');
    expect(ids('qrcode wifi')[0]).toBe('qrcode');
    expect(ids('JSON')[0]).toBe('json');
    expect(ids('JSON')).toContain('json-schema');
    expect(ids('JSON')).toContain('json-diff');
  });
  it('does not accept punctuation or unrelated words as matches', () => {
    for (const query of ['   ', '---', '没有这样的工具xyz', '([*.*+])']) expect(ids(query)).toEqual([]);
  });
  it('finds the entire category by its name and accepts common tool suffixes', () => {
    for (const { studio } of index) {
      expect(ids(studio.category).sort()).toEqual(index.filter(item => item.studio.category === studio.category).map(item => item.page.id).sort());
    }
    expect(ids('时间戳转换器')[0]).toBe('unix-time-studio');
    expect(ids('正则工具')[0]).toBe('regex');
    expect(ids('PDF 拆分')[0]).toBe('pdf');
    expect(ids('pdf 转 jpg')).not.toContain('pdf');
    expect(ids('URL 编码')[0]).toBe('url');
  });
  it.each([
    ['二维码解析', 'qrcode', 'decode'], ['scan QR', 'qrcode', 'decode'],
    ['快捷指令', 'video-download', 'shortcut'], ['下载视频快捷指令', 'video-download', 'shortcut'],
    ['iPhone shortcut', 'video-download', 'shortcut'],
    ['PDF 转 PNG', 'pdf', 'toImage'], ['PDF to images', 'pdf', 'toImage'],
    ['表情包拆分', 'image', 'split'], ['PNG 转 SVG', 'image', 'vectorizer'],
    ['image to SVG', 'image', 'vectorizer'], ['渐变', 'css-generator', 'gradient'],
    ['border-radius', 'css-generator', 'radius'], ['毛玻璃', 'css-generator', 'glass'],
  ])('opens the correct panel for %s', (query, id, key) => {
    const [hit] = searchTools(index, query);
    expect(hit.page.id).toBe(id);
    expect(hit.mode?.key).toBe(key);
    expect(searchTools(index, id)[0].mode).toBeUndefined();
  });
});
