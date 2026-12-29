import yaml from 'js-yaml';
import { isNumber, LosslessNumber } from 'lossless-json';
import { assertJsonBudget } from '../text/contentCore';
import { parseNativeJson, stringifyExactJson } from './jsonText';

// js-yaml exports the scalar types but @types/js-yaml currently omits them.
const { types } = yaml as typeof yaml & { types: Record<'int' | 'float', yaml.Type> };
const exactNumericType = (name: 'int' | 'float') => new yaml.Type('tag:yaml.org,2002:' + name, {
  kind: 'scalar',
  resolve: types[name].resolve,
  construct: (raw: string) => {
    const decimal = raw.replace(/^\+/, '').replace(/^(-?)0+(?=\d)/, '$1')
      .replace(/^\./, '0.').replace(/\.(?=[eE]|$)/, '.0');
    if (isNumber(decimal)) return new LosslessNumber(decimal);
    const value: number = types[name].construct(raw);
    if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
      throw new Error('This YAML number cannot be converted safely. Quote the value or use decimal notation.');
    }
    return value;
  },
});
const schema = yaml.DEFAULT_SCHEMA.extend({ implicit: [exactNumericType('int'), exactNumericType('float')] });

export function yamlToJson(text: string) {
  const data = yaml.load(text, { schema }) ?? null;
  assertJsonBudget(data);
  return stringifyExactJson(data, 2);
}

export const jsonToYaml = (text: string) => yaml.dump(parseNativeJson(text));
