import { compareNumber, isLosslessNumber } from 'lossless-json';
import { stringifyExactJson, type JsonValue } from './jsonText';

export type { JsonPrimitive, JsonValue } from './jsonText';
export type DiffKind = 'same' | 'added' | 'removed' | 'changed';
type MutableJsonContainer = JsonValue[] | { [key: string]: JsonValue };

export interface DiffNode {
  key: string;
  path: Array<string | number>;
  displayPath: string;
  kind: DiffKind;
  left?: JsonValue;
  right?: JsonValue;
  children?: DiffNode[];
}

export interface JsonPatchOp {
  op: 'add' | 'remove' | 'replace';
  path: string;
  value?: JsonValue;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value) && !isLosslessNumber(value);

const getDiffContainerValue = (
  container: Record<string, JsonValue> | JsonValue[],
  key: string,
): JsonValue => (Array.isArray(container) ? container[Number(key)] : container[key]);

const numeric = (value: JsonValue) => typeof value === 'number' || isLosslessNumber(value);

export const previewValue = (value: JsonValue | undefined) =>
  value === undefined ? 'undefined' : stringifyExactJson(value);

const formatJsonPath = (segments: Array<string | number>): string =>
  segments.reduce<string>((path, segment) => {
    if (typeof segment === 'number') return `${path}[${segment}]`;
    if (/^[A-Za-z_$][\w$]*$/.test(segment)) return `${path}.${segment}`;
    return `${path}[${JSON.stringify(segment)}]`;
  }, 'root');

export const toJsonPointer = (segments: Array<string | number>) =>
  segments.length === 0
    ? ''
    : `/${segments.map(segment => String(segment).replace(/~/g, '~0').replace(/\//g, '~1')).join('/')}`;

export const buildDiff = (left: JsonValue, right: JsonValue, key = 'root', path: Array<string | number> = []): DiffNode => {
  const displayPath = formatJsonPath(path);
  if (left === right || (numeric(left) && numeric(right) && compareNumber(String(left), String(right)) === 0)) {
    return { key, path, displayPath, kind: 'same', left, right };
  }

  const bothArrays = Array.isArray(left) && Array.isArray(right);
  const bothObjects = isRecord(left) && isRecord(right);

  if (bothArrays || bothObjects) {
    const leftContainer = left as Record<string, JsonValue> | JsonValue[];
    const rightContainer = right as Record<string, JsonValue> | JsonValue[];
    const keys = Array.from(
      new Set([...Object.keys(leftContainer), ...Object.keys(rightContainer)]),
    ).sort((a, b) => {
      const aNum = Number(a);
      const bNum = Number(b);
      if (Number.isInteger(aNum) && Number.isInteger(bNum)) return aNum - bNum;
      return a.localeCompare(b);
    });

    const children: DiffNode[] = keys.map(childKey => {
      const hasLeft = Object.prototype.hasOwnProperty.call(leftContainer, childKey);
      const hasRight = Object.prototype.hasOwnProperty.call(rightContainer, childKey);
      const childSegment = bothArrays ? Number(childKey) : childKey;
      const childPath = [...path, childSegment];
      if (!hasLeft) return { key: childKey, path: childPath, displayPath: formatJsonPath(childPath), kind: 'added' as const, right: getDiffContainerValue(rightContainer, childKey) };
      if (!hasRight) return { key: childKey, path: childPath, displayPath: formatJsonPath(childPath), kind: 'removed' as const, left: getDiffContainerValue(leftContainer, childKey) };
      return buildDiff(
        getDiffContainerValue(leftContainer, childKey),
        getDiffContainerValue(rightContainer, childKey),
        childKey,
        childPath,
      );
    });

    if (children.every(child => child.kind === 'same')) {
      return { key, path, displayPath, kind: 'same', left, right };
    }
    return { key, path, displayPath, kind: 'changed', left, right, children };
  }

  return { key, path, displayPath, kind: 'changed', left, right };
};

export const countDiffs = (node: DiffNode): Record<DiffKind, number> => {
  const counts: Record<DiffKind, number> = { same: 0, added: 0, removed: 0, changed: 0 };
  const visit = (item: DiffNode) => {
    counts[item.kind] += 1;
    item.children?.forEach(visit);
  };
  visit(node);
  return counts;
};

const cloneJsonContainer = (value: JsonValue): MutableJsonContainer =>
  Array.isArray(value) ? [...value] : isRecord(value) ? { ...value } as { [key: string]: JsonValue } : {};

const getJsonChild = (container: MutableJsonContainer, segment: string | number): JsonValue | undefined =>
  Array.isArray(container) ? container[Number(segment)] : container[String(segment)];

const setJsonChild = (container: MutableJsonContainer, segment: string | number, value: JsonValue) => {
  if (Array.isArray(container)) {
    if (Number(segment) > container.length) throw new Error('请先合并前面的数组元素，或合并整个数组。');
    container[Number(segment)] = value;
  } else {
    Object.defineProperty(container, String(segment), { value, enumerable: true, writable: true, configurable: true });
  }
};

export const setValueAtPath = (obj: JsonValue, path: (string | number)[], value: JsonValue | undefined): JsonValue => {
  if (value === undefined) return obj;
  if (path.length === 0) return value;
  const newObj = cloneJsonContainer(obj);
  let curr = newObj;
  for (let i = 0; i < path.length - 1; i++) {
    const seg = path[i];
    const nextSeg = path[i + 1];
    const isNextArray = typeof nextSeg === 'number';
    const currentChild = getJsonChild(curr, seg);
    if (currentChild === undefined || currentChild === null) {
      setJsonChild(curr, seg, isNextArray ? [] : {});
    } else {
      setJsonChild(curr, seg, cloneJsonContainer(currentChild));
    }
    curr = getJsonChild(curr, seg) as MutableJsonContainer;
  }
  const lastSeg = path[path.length - 1];
  setJsonChild(curr, lastSeg, value);
  return newObj;
};

export const deleteValueAtPath = (obj: JsonValue, path: (string | number)[]): JsonValue => {
  if (path.length === 0) return obj;
  const newObj = cloneJsonContainer(obj);
  let curr = newObj;
  for (let i = 0; i < path.length - 1; i++) {
    const seg = path[i];
    const currentChild = getJsonChild(curr, seg);
    if (currentChild === undefined || currentChild === null) return obj;
    setJsonChild(curr, seg, cloneJsonContainer(currentChild));
    curr = getJsonChild(curr, seg) as MutableJsonContainer;
  }
  const lastSeg = path[path.length - 1];
  if (Array.isArray(curr)) {
    curr.splice(Number(lastSeg), 1);
  } else {
    delete curr[lastSeg];
  }
  return newObj;
};

export const generateJsonPatch = (node: DiffNode): JsonPatchOp[] => {
  const removals: JsonPatchOp[] = [];
  const ops: JsonPatchOp[] = [];
  const visit = (n: DiffNode) => {
    if (n.kind === 'added') {
      ops.push({
        op: 'add',
        path: toJsonPointer(n.path),
        value: n.right,
      });
    } else if (n.kind === 'removed') {
      removals.push({
        op: 'remove',
        path: toJsonPointer(n.path),
      });
    } else if (n.kind === 'changed' && !n.children) {
      ops.push({
        op: 'replace',
        path: toJsonPointer(n.path),
        value: n.right,
      });
    }
    n.children?.forEach(visit);
  };
  visit(node);
  // Array children are visited in increasing index order. Only tail elements
  // are added/removed, so reverse the removals and keep additions in order.
  return [...removals.reverse(), ...ops];
};
