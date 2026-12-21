// Reconstruct native motion samples column by column. Each varying column
// starts with its decimal scale and prediction order, followed by signed
// differences in the same printable five-bit encoding used for polylines.
export function decodeMotionRows(count, columns) {
  const rows = Array.from({length: count}, () => []);
  for (const column of columns) {
    if (typeof column === 'number') {
      for (const row of rows) row.push(column);
      continue;
    }
    const header = column.charCodeAt(0) - 65;
    const scale = 10 ** Math.floor(header / 3), order = header % 3;
    let previous = 0, change = 0, position = 1;
    for (const row of rows) {
      const negativeZero = column[position] === '!';
      if (negativeZero) position++;
      // A missing suffix denotes zero residuals in the remaining samples.
      let residual = 0, place = 1;
      while (position < column.length) {
        const digit = column.charCodeAt(position++) - 63;
        residual += (digit % 32) * place;
        if (digit < 32) break;
        place *= 32;
      }
      const delta = residual % 2 ? -(residual + 1) / 2 : residual / 2;
      const sample = delta + (order ? previous : 0) + (order === 2 ? change : 0);
      change = sample - previous;
      previous = sample;
      row.push(negativeZero ? -0 : sample / scale);
    }
  }
  return rows;
}
