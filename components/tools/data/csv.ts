import { isLosslessNumber } from 'lossless-json';
import Papa from 'papaparse';
import { parseExactJson, type JsonValue } from './jsonText';

const cell = (value: JsonValue | undefined): string => {
  if (value == null) return '';
  if (typeof value === 'object' && !isLosslessNumber(value)) {
    throw new Error('CSV 无法表示嵌套对象或数组，请先展开字段。');
  }
  return String(value);
};

export function jsonToCsv(text: string, delimiter = '') {
  const rows = parseExactJson(text);
  if (!Array.isArray(rows) || !rows.length) {
    throw new Error('请提供非空的对象数组或二维数组。');
  }
  const options = { delimiter: delimiter || ',', newline: '\n' };
  if (rows.every(Array.isArray)) {
    return Papa.unparse(rows.map(row => row.map(cell)), options);
  }
  if (!rows.every((row): row is Record<string, JsonValue> =>
    !!row && typeof row === 'object' && !Array.isArray(row) && !isLosslessNumber(row))) {
    throw new Error('请提供非空的对象数组或二维数组。');
  }

  // Papa's default field inference only inspects row 1. An explicit matrix also
  // prevents inherited properties (e.g. "constructor") from filling missing cells.
  const fields = Array.from(new Set(rows.flatMap(row => Object.keys(row))));
  if (!fields.length) throw new Error('没有可导出的字段。');
  if (fields.length * rows.length > 1_000_000) throw new Error('CSV 输出最多支持 100 万个单元格。');
  const data = rows.map(row => fields.map(key => cell(Object.hasOwn(row, key) ? row[key] : undefined)));
  return Papa.unparse([fields, ...data], options);
}

export function csvToJson(text: string, header: boolean, delimiter = '') {
  const { data, errors } = Papa.parse<string[]>(text, { delimiter, skipEmptyLines: true });
  const problem = errors.find(error => error.code !== 'UndetectableDelimiter' || data.some(row => row.length !== 1));
  if (problem) throw new Error(problem.message);
  if (!header || !data.length) return JSON.stringify(data, null, 2);
  const [fields, ...rows] = data;
  if (new Set(fields).size !== fields.length) {
    throw new Error('CSV 字段名重复，请修改表头或关闭“首行作为字段名”。');
  }
  const records = rows.map(row => {
    if (row.length !== fields.length) throw new Error('CSV 行列数与表头不一致。');
    return Object.fromEntries(fields.map((key, index) => [key, row[index]]));
  });
  return JSON.stringify(records, null, 2);
}
