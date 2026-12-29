// Validate once, then change whitespace only. Rebuilding an object would drop duplicate
// keys, reorder numeric keys and rewrite number tokens and escape sequences.
export function formatJson(input: string, indent = 0) {
  JSON.parse(input);
  const tokens = input.matchAll(/"(?:[^"\\]|\\.)*"|[^\s"{}[\],:]+|[{}[\],:]/g);
  let output = '';
  let previous = '';
  let depth = 0;
  for (const [token] of tokens) {
    const closing = token === '}' || token === ']';
    const afterOpen = previous === '{' || previous === '[';
    if (closing) depth--;
    const emptyContainer = closing && afterOpen;
    if (indent && !emptyContainer && (previous === ',' || closing || afterOpen)) {
      if (depth > 100 || output.length + depth * indent > 16_000_000) {
        throw new Error('JSON formatting limit: 100 levels and 16 million output characters');
      }
      output += '\n' + ' '.repeat(depth * indent);
    }
    output += indent && token === ':' ? ': ' : token;
    if (token === '{' || token === '[') depth++;
    previous = token;
  }
  return output;
}
