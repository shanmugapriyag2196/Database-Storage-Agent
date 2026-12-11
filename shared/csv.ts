/** Minimal RFC 4180 CSV helpers, shared by the server (export) and browser (import). */

function cell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function csvLine(values: string[]): string {
  return values.map(cell).join(',') + '\r\n';
}

export function toCsv(headers: string[], rows: string[][]): string {
  return csvLine(headers) + rows.map(csvLine).join('');
}

export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let sawAnything = false;

  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    if (!(row.length === 1 && row[0] === '' && !sawAnything)) out.push(row);
    row = [];
    sawAnything = false;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') {
      quoted = true;
      sawAnything = true;
    } else if (ch === ',') {
      sawAnything = true;
      endField();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else {
      sawAnything = true;
      field += ch;
    }
  }
  if (field !== '' || row.length > 0 || sawAnything) endRow();
  return out;
}
