import fs from 'node:fs';
import ts from 'typescript';
import yaml from 'js-yaml';
import { renderCatalog, validateContracts } from './catalog-contracts.mjs';
const registry = fs.readFileSync('components/tools/registry.ts', 'utf8');
const imports = new Map([...registry.matchAll(/const (\w+) = lazyNamed\(\(\) => import\('([^']+)'\)/g)].map(m => [m[1], m[2]]));
const catalog = [];
for (const entry of registry.matchAll(/\{\s*id:\s*'([^']+)'[\s\S]*?component:\s*(\w+)\s*\}/g)) {
  const file = `components/tools/${imports.get(entry[2]).replace('./','')}.tsx`;
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const defaultTab = source.text.match(/defaultTab="([^"]+)"/)?.[1];
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'subTools' && ts.isArrayLiteralExpression(node.initializer)) {
      for (const tool of node.initializer.elements) {
        const values = Object.fromEntries(tool.properties.filter(p => ts.isPropertyAssignment(p) && ts.isStringLiteral(p.initializer)).map(p => [p.name.getText(source), p.initializer.text]));
        catalog.push({ studioId: entry[1], id: values.id, name: values.name, ...(values.id === defaultTab && { isDefault: true }), description: values.description || '', stage: values.stage, route: `/tools/${entry[1]}#${values.id}` });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
const contracts = yaml.load(fs.readFileSync('components/tools/studios/tool-contracts.yml', 'utf8'));
const rows = validateContracts(catalog, contracts);
const outputs = {
  'src/tool-catalog.json': JSON.stringify(catalog, null, 2) + '\n',
  'docs/tool-catalog.md': renderCatalog(rows),
};
for (const [file, content] of Object.entries(outputs)) {
  if (process.argv.includes('--check')) {
    if (!fs.existsSync(file) || fs.readFileSync(file,'utf8') !== content) throw new Error(`Stale tool catalog: ${file}`);
  } else fs.writeFileSync(file, content);
}
console.log(`Tool catalog: ${catalog.length} entries`);
