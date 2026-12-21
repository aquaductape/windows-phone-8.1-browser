import {decodeMotionRows} from '../src/motion-rows.js';

function encodeInteger(n) {
  let value = n < 0 ? -2 * n - 1 : 2 * n;
  if (!Number.isSafeInteger(value)) return;
  let result = '';
  while (value >= 32) {
    result += String.fromCharCode(95 + value % 32);
    value = Math.floor(value / 32);
  }
  return result + String.fromCharCode(63 + value);
}

function encodeColumn(samples) {
  if (!Object.is(samples[0], -0) && samples.every(n => Object.is(n, samples[0]))) return samples[0];
  let exponent = 0;
  for (; exponent <= 12; exponent++) {
    const scale = 10 ** exponent;
    if (samples.every(n => {
      const integer = Math.round(n * scale);
      return Number.isSafeInteger(integer) && Object.is(integer / scale, n);
    })) break;
  }
  if (exponent > 12) return;
  const values = samples.map(n => Math.round(n * 10 ** exponent));
  let best;
  // Smooth tracks are often smaller as first or second differences.
  // Discrete properties like visibility can be shorter as absolute values.
  for (const order of [0, 1, 2]) {
    let previous = 0, change = 0, text = '';
    for (const n of values) {
      const residual = n - (order ? previous : 0) - (order === 2 ? change : 0);
      const encoded = encodeInteger(residual);
      if (encoded === undefined) { text = null; break; }
      text += Object.is(n, -0) ? '!' + encoded : encoded;
      change = n - previous;
      previous = n;
    }
    if (text === null) continue;
    const column = String.fromCharCode(65 + 3 * exponent + order) + text.replace(/\?+$/, '');
    if (best === undefined || column.length < best.length) best = column;
  }
  return best;
}

function numberLiteral(node) {
  if (node?.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'Literal') {
    return typeof node.argument.value === 'number' ? -node.argument.value : NaN;
  }
  return node?.type === 'Literal' && typeof node.value === 'number' ? node.value : NaN;
}

function pack(node) {
  if (node.elements.length < 3 || !node.elements.every(row => row?.type === 'ArrayExpression' &&
      row.elements.length === node.elements[0].elements.length && row.elements.length)) return;
  const rows = node.elements.map(row => row.elements.map(numberLiteral));
  if (!rows.every(row => row.every(Number.isFinite))) return;
  const columns = rows[0].map((_, i) => encodeColumn(rows.map(row => row[i])));
  if (columns.some(column => column === undefined)) return;
  const decoded = decodeMotionRows(rows.length, columns);
  if (!rows.every((row, i) => row.every((v, j) => Object.is(v, decoded[i][j])))) return;
  return `/* @__PURE__ */ decodeMotionRows(${rows.length},${JSON.stringify(columns)})`;
}

// Pack only static numeric arrays declared at module scope. Run after the JSX
// compiler so component files may keep their measured tables beside the UI.
export function motionTables() {
  return {
    name: 'pack-measured-motion', apply: 'build', enforce: 'post',
    transform(code, id) {
      if (!/\/src\/[^/]+\.jsx?$/.test(id) || !code.includes('[')) return;
      const replacements = [];
      function visit(node) {
        if (node?.type === 'ConditionalExpression') {
          visit(node.consequent);visit(node.alternate);
        } else if (node?.type === 'ObjectExpression') {
          for (const prop of node.properties) visit(prop.value);
        } else if (node?.type === 'ArrayExpression') {
          const packed = pack(node);
          if (packed && packed.length < node.end - node.start) {
            replacements.push([node.start, node.end, packed]);
          } else {
            for (const item of node.elements) visit(item);
          }
        }
      }
      for (const statement of this.parse(code).body) {
        const declaration = statement.declaration || statement;
        if (statement.type === 'ExportDefaultDeclaration') visit(declaration);
        else if (declaration.type === 'VariableDeclaration' && declaration.kind === 'const') {
          for (const {init} of declaration.declarations) visit(init);
        }
      }
      if (!replacements.length) return;
      for (const [start, end, packed] of replacements.reverse()) code=code.slice(0,start)+packed+code.slice(end);
      return `import {decodeMotionRows} from './motion-rows.js';\n${code}`;
    }
  };
}
