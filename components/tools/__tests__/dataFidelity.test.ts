import { describe, expect, it } from 'vitest';
import { csvToJson, jsonToCsv } from '../data/csv';
import { jsonToYaml, yamlToJson } from '../data/yaml';
import { formatJson } from '../data/jsonLayout';
import { parseExactJson, parseNativeJson, stringifyExactJson } from '../data/jsonText';
import { buildDiff, generateJsonPatch, previewValue, setValueAtPath } from '../data/jsonDiffCore';

describe('exact JSON text and numeric equality', () => {
  it('changes only whitespace in validated JSON, including escaped quotes and duplicate keys', () => {
    const raw = String.raw`{"2":9007199254740993,"1":-0,"v":1.2300E+42,"v":1e400,"s":"\u4e2d \", {}","a":[true,false,null,[],{}]}`;
    expect(formatJson(formatJson(raw, 4))).toEqual(raw);
    expect(formatJson('[ ]', 2)).toBe('[]');
    expect(() => formatJson('{"a":1,}', 2)).toThrow();
    expect(() => formatJson('['.repeat(102) + '0' + ']'.repeat(102), 2)).toThrow('limit');
    expect(() => formatJson('['.repeat(101) + ']'.repeat(101))).toThrow('limit');
    expect(formatJson('['.repeat(100) + ']'.repeat(100))).toHaveLength(200);
  });

  it('preserves a large ID in a patch, preview and partial merge without changing other fields', () => {
    const a = parseExactJson('{"id":9007199254740992,"rate":0.10000000000000001}');
    const b = parseExactJson('{"id":9007199254740993,"rate":0.1}');
    const diff = buildDiff(a, b);
    expect(stringifyExactJson(generateJsonPatch(diff))).toBe('[{"op":"replace","path":"/id","value":9007199254740993},{"op":"replace","path":"/rate","value":0.1}]');
    const id = diff.children![0];
    expect(previewValue(id.right)).toBe('9007199254740993');
    expect(stringifyExactJson(setValueAtPath(a, id.path, id.right))).toBe('{"id":9007199254740993,"rate":0.10000000000000001}');
  });

  it('does not silently fill skipped array positions with null on a partial merge', () => {
    expect(() => setValueAtPath([1], [2], 3)).toThrow('数组');
    expect(setValueAtPath([1], [1], 2)).toEqual([1, 2]);
  });

  it('compares distinct numeric spellings by value and preserves special object keys', () => {
    expect(buildDiff(parseExactJson('[-0,1e400,0.10]'), parseExactJson('[0,10e399,1e-1]')).kind).toBe('same');
    expect(buildDiff(parseExactJson('1e400'), parseExactJson('1e401')).kind).toBe('changed');
    const raw = '{"__proto__":1,"isLosslessNumber":true,"value":"9"}';
    expect(stringifyExactJson(parseExactJson(raw))).toBe(raw);
    expect(() => parseExactJson('{"id":1,"id":2}')).toThrow();
    expect(() => parseExactJson('1e99999999999999999')).toThrow();
  });

  it('rejects precision loss in consumers that require native numbers', () => {
    expect(parseNativeJson('{"data":[-0,0.10,1e3]}')).toEqual({ data: [-0, 0.1, 1000] });
    for (const num of ['9007199254740993', '0.10000000000000001', '1e400', '1e-400']) {
      expect(() => parseNativeJson(num)).toThrow('precision');
    }
  });
});

describe('YAML numeric fidelity', () => {
  it('keeps numeric scalars exact and quoted scalars distinct', () => {
    const json = yamlToJson('id: 9007199254740993\nrate: .10000000000000001\nok: true\ncode: "001"\nvalues: [001, 0x10, !!int 9007199254740993]');
    expect(formatJson(json)).toBe('{"id":9007199254740993,"rate":0.10000000000000001,"ok":true,"code":"001","values":[1,16,9007199254740993]}');
    expect(() => jsonToYaml(json)).toThrow('precision');
    expect(() => yamlToJson('value: .inf')).toThrow();
    expect(JSON.parse(yamlToJson(jsonToYaml('{"value":5,"code":"001"}')))).toEqual({ value: 5, code: '001' });
  });
});

describe('CSV field fidelity', () => {
  it('counts matrix cells and expanded sparse records before constructing output', () => {
    expect(jsonToCsv('[[1,2],[3]]', ',', 3)).toBe('1,2\n3');
    expect(() => jsonToCsv('[[1,2],[3]]', ',', 2)).toThrow('单元格');
    expect(() => jsonToCsv('[{"a":1},{"b":2}]', ',', 3)).toThrow('单元格');
    expect(() => jsonToCsv('[[]]')).toThrow('字段');
  });
  it('distinguishes quoted empty single cells from physical blank lines', () => {
    const csv = jsonToCsv('[{"title":null},{"title":"a\\nb"},{"title":""}]');
    expect(csv).toBe('title\n""\n"a\nb"\n""');
    expect(JSON.parse(csvToJson('\uFEFF' + csv + '\n\n', true))).toEqual([{ title: '' }, { title: 'a\nb' }, { title: '' }]);
    expect(JSON.parse(csvToJson('""\r\n\r\nx\r\n""', false))).toEqual([[''], ['x'], ['']]);
  });
  it('unions fields and handles literal prototype keys, decimals, empty cells, zero and false', () => {
    const csv = jsonToCsv('[{"id":9007199254740993},{"id":2,"extra":"a;b","constructor":false},{"extra":null,"__proto__":0}]', ';');
    expect(csv).toBe('id;extra;constructor;__proto__\n9007199254740993;;;\n2;"a;b";false;\n;;;0');
    expect(JSON.parse(csvToJson(csv, true, ';'))[2]).toEqual(JSON.parse('{"id":"","extra":"","constructor":"","__proto__":"0"}'));
    expect(jsonToCsv('[["x","y"],[1.00,2e4]]')).toBe('x,y\n1.00,2e4');
  });
  it('rejects mixed or nested rows and ambiguous column names', () => {
    for (const input of ['[]', '[{}]', '[1]', '[{"a":{}},{}]', '[[],{}]', '[[[1]]]']) {
      expect(() => jsonToCsv(input)).toThrow();
    }
    expect(() => csvToJson('id,id\n1,2', true)).toThrow('重复');
    expect(() => csvToJson('a,b\n1', true, ',')).toThrow();
    expect(JSON.parse(csvToJson('id\n1', true))).toEqual([{ id: '1' }]);
  });
});
