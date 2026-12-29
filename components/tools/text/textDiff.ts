type Operation = 'added' | 'removed' | 'unchanged';
interface Change {
  type: Operation;
  value: string;
  lineNum1?: number;
  lineNum2?: number;
}
interface Token {
  type: Operation;
  value: string;
}
interface Cell {
  lineNum: number;
  value: string;
  tokens?: Token[];
}
export interface AlignedDiffRow {
  type: Operation | 'modified';
  left?: Cell;
  right?: Cell;
}
export interface TextDiff {
  rows: AlignedDiffRow[];
  leftCount: number;
  rightCount: number;
  additions: number;
  deletions: number;
  coarse: boolean;
  limitedHighlights: boolean;
}

const MAX_LINES = 20_000;
const MAX_BYTES = 1_000_000;
const MAX_CELLS = 2_000_000;

// The common prefix and suffix never enter the quadratic longest-common-subsequence
// table. Its row/column zero count towards the budget, including very narrow inputs.
function compare(left: string[], right: string[], limit: number) {
  let start = 0;
  let end1 = left.length, end2 = right.length;
  while (start < end1 && start < end2 && left[start] === right[start]) start++;
  while (end1 > start && end2 > start && left[end1 - 1] === right[end2 - 1]) {
    end1--;
    end2--;
  }

  const n = end1 - start, m = end2 - start;
  const stride = m + 1;
  const cells = n && m ? (n + 1) * stride : 0;
  const coarse = cells > limit;
  const matrix = new Uint32Array(coarse ? 0 : cells);
  if (!coarse && cells) {
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const pos = i * stride + j;
        matrix[pos] = left[start + i - 1] === right[start + j - 1]
          ? matrix[pos - stride - 1] + 1
          : Math.max(matrix[pos - stride], matrix[pos - 1]);
      }
    }
  }

  // When the middle is too large, represent it as a single replacement block.
  // This still reconstructs both inputs, without claiming a minimal edit script.
  const changes: Change[] = [];
  for (let i = left.length, j = right.length; i > end1; i--, j--) {
    changes.push({ type: 'unchanged', value: left[i - 1], lineNum1: i, lineNum2: j });
  }
  let i = end1, j = end2;
  while (i > start || j > start) {
    const pos = (i - start) * stride + j - start;
    if (!coarse && i > start && j > start && left[i - 1] === right[j - 1]) {
      changes.push({ type: 'unchanged', value: left[i - 1], lineNum1: i--, lineNum2: j-- });
    } else if (j > start && (i === start || coarse || matrix[pos - 1] >= matrix[pos - stride])) {
      changes.push({ type: 'added', value: right[j - 1], lineNum2: j-- });
    } else {
      changes.push({ type: 'removed', value: left[i - 1], lineNum1: i-- });
    }
  }
  for (; i > 0; i--) {
    changes.push({ type: 'unchanged', value: left[i - 1], lineNum1: i, lineNum2: i });
  }
  return { changes: changes.reverse(), cells, coarse };
}

function append(tokens: Token[], { type, value }: Change) {
  const previous = tokens.at(-1);
  if (previous?.type === type) previous.value += value;
  else tokens.push({ type, value });
}

function highlight(left: Cell, right: Cell, budget: { cells: number; spans: number }) {
  if (left.value.length + right.value.length > 8192 || budget.cells <= 0 || budget.spans <= 0) return false;
  const tokenize = (line: string) => line.match(/[a-zA-Z0-9]+|\s+|./gu) ?? [];
  const diff = compare(tokenize(left.value), tokenize(right.value), Math.min(100_000, budget.cells));
  if (diff.coarse) return false;
  budget.cells -= diff.cells;
  const oldTokens: Token[] = [], newTokens: Token[] = [];
  for (const change of diff.changes) {
    if (change.type !== 'added') append(oldTokens, change);
    if (change.type !== 'removed') append(newTokens, change);
  }
  budget.spans -= oldTokens.length + newTokens.length;
  if (budget.spans < 0) return false;
  left.tokens = oldTokens;
  right.tokens = newTokens;
  return true;
}

export function compareText(oldText: string, newText: string): TextDiff {
  if (oldText.length + newText.length > MAX_BYTES ||
      new TextEncoder().encode(oldText + newText).length > MAX_BYTES) {
    throw new Error('比较文本合计超过 1 MB，请缩小输入。');
  }
  const lines = (text: string) => text ? text.split(/\r\n?|\n/, MAX_LINES + 1) : [];
  const left = lines(oldText), right = lines(newText);
  if (left.length > MAX_LINES || right.length > MAX_LINES) {
    throw new Error('每侧最多比较 20,000 行，请分段处理。');
  }
  const { changes, coarse } = compare(left, right, MAX_CELLS);
  const rows: AlignedDiffRow[] = [];
  const result: TextDiff = {
    rows, leftCount: left.length, rightCount: right.length,
    additions: 0, deletions: 0, coarse, limitedHighlights: false,
  };
  const budget = { cells: MAX_CELLS, spans: 12_000 };
  const removed: Cell[] = [], added: Cell[] = [];
  const flush = () => {
    for (let index = 0; index < Math.max(removed.length, added.length); index++) {
      const a = removed[index], b = added[index];
      if (a && b) {
        if (!coarse && !highlight(a, b, budget)) result.limitedHighlights = true;
        rows.push({ type: 'modified', left: a, right: b });
      } else if (a) rows.push({ type: 'removed', left: a });
      else rows.push({ type: 'added', right: b });
    }
    removed.length = added.length = 0;
  };
  for (const change of changes) {
    const { value, lineNum1, lineNum2 } = change;
    if (change.type === 'unchanged') {
      flush();
      rows.push({ type: 'unchanged', left: { lineNum: lineNum1!, value }, right: { lineNum: lineNum2!, value } });
    } else if (change.type === 'removed') {
      removed.push({ lineNum: lineNum1!, value });
      result.deletions++;
    } else {
      added.push({ lineNum: lineNum2!, value });
      result.additions++;
    }
  }
  flush();
  return result;
}
