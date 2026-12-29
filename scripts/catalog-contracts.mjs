import { readFileSync } from 'node:fs';
import ts from 'typescript';

const network = { local: '本地', remote: '请求外部服务', optional: '按需联网' };
const storage = { memory: '页面内存', draft: '标签页草稿', stash: '按需暂存', sensitive: '仅限本标签页', cache: '本机缓存', preferences: '保存偏好' };

const requiredFields = ['input', 'output', 'limit', 'normal', 'edge', 'check'];
const allowedFields = new Set([...requiredFields, 'proof', 'network', 'storage']);

function testDeclarations(path, text) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  const declarations = [];
  const visit = node => {
    if (ts.isCallExpression(node)) {
      const call = node.expression.getText(source);
      if (['describe.skip', 'test.describe.skip', 'it.skip', 'test.skip'].includes(call)) return;
      const title = node.arguments[0];
      if ((call === 'it' || call === 'test') && title && ts.isStringLiteralLike(title)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        declarations.push({ title: title.text, line: line + 1 });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return declarations;
}

function evidence(reference, read, tests) {
  if (!reference) return '人工核对';
  const [kind, file, title, extra] = typeof reference === 'string' ? reference.split('#') : [];
  if (!['unit', 'e2e'].includes(kind) || !/^[a-zA-Z0-9-]+$/.test(file) || !title?.trim() || extra !== undefined) {
    throw new Error('Expected test reference in the form e2e#file#test title prefix');
  }
  const path = kind === 'unit' ? 'components/tools/__tests__/' + file + '.test.ts' : 'tests/e2e/' + file + '.spec.ts';
  if (!tests.has(path)) tests.set(path, testDeclarations(path, read(path)));
  const matches = tests.get(path).filter(item => item.title.startsWith(title));
  if (!matches.length) throw new Error('Missing test ' + reference);
  if (matches.length > 1) throw new Error('Ambiguous test ' + reference);
  return '[' + (kind === 'unit' ? '单元' : '浏览器') + '](../' + path + '#L' + matches[0].line + ')';
}

export function validateContracts(pages, contracts, read = path => readFileSync(path, 'utf8')) {
  const pending = new Set(Object.keys(contracts));
  const tests = new Map();
  const rows = pages.map(page => {
    const key = page.studioId + '#' + page.id;
    const contract = contracts[key];
    if (!contract || !pending.delete(key)) throw new Error('Missing or duplicate contract for ' + key);
    if (!['experimental', 'supported'].includes(page.stage)) throw new Error('Missing or invalid stage for ' + key);
    if (!Object.hasOwn(network, contract.network) || !Object.hasOwn(storage, contract.storage)) {
      throw new Error('Invalid network or storage policy for ' + key);
    }
    for (const field of Object.keys(contract)) {
      if (!allowedFields.has(field)) throw new Error('Unknown field ' + field + ' for ' + key);
    }
    const required = page.stage === 'supported' ? [...requiredFields, 'proof'] : requiredFields;
    for (const field of required) {
      if (typeof contract[field] !== 'string' || !contract[field].trim()) throw new Error('Missing ' + field + ' for ' + key);
    }
    return { ...page, ...contract, network: network[contract.network], storage: storage[contract.storage], link: evidence(contract.proof, read, tests) };
  });
  if (pending.size) throw new Error('Unregistered contracts: ' + [...pending].join(', '));
  return rows;
}

export function renderCatalog(rows) {
  const lines = [
    '# 工具目录',
    '',
    '由工作室定义和 [验收记录](../components/tools/studios/tool-contracts.yml) 自动生成。修改后运行 `npm run catalog:generate`。',
    '',
    '已支持的工具需要常规样例、边界样例、结果核对方法和至少一项相关自动化测试。测试链接指向具体用例，未覆盖的样例仍需人工核对。实验性工具的结果需要额外复核。',
    '',
    '联网范围指工具对外部服务的访问，不含加载站点自身资源。保存范围描述输入和结果的主要去向，不含用户主动下载或复制。普通暂存会写入本机，敏感输入派生的暂存仅在当前标签页保留至刷新。具体规则见 [README](../README.md)。',
  ];
  function row(...cells) {
    lines.push('| ' + cells.map(value => value.replaceAll('|', '\\|').replaceAll('\n', ' ')).join(' | ') + ' |');
  }
  for (const studio of new Set(rows.map(item => item.studioId))) {
    const tools = rows.filter(item => item.studioId === studio);
    lines.push('', '## ' + studio, '');
    row('工具', '地址', '成熟度', '输入 → 输出', '联网', '保存', '处理边界');
    lines.push('|---|---|---|---|---|---|---|');
    for (const tool of tools) row(tool.name, tool.route, tool.stage, tool.input + ' → ' + tool.output, tool.network, tool.storage, tool.limit);
    lines.push('');
    row('工具', '常规样例', '边界样例', '结果核对方法', '相关测试');
    lines.push('|---|---|---|---|---|');
    for (const tool of tools) row(tool.name, tool.normal, tool.edge, tool.check, tool.link);
  }
  return lines.join('\n') + '\n';
}
