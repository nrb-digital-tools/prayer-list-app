// Read a list from a .txt or .csv file (for the "Work through a list" field of a point).

// A .txt file: one row per line, one cell per row. A .csv file: rows and columns.
// In a .csv file the separator is a comma, semicolon, or tab (the one found most in the first line).
// Quoted cells can hold separators, line breaks, and "" for one quote mark. Empty rows are dropped.
export function parseTable(text: string, kind: "txt" | "csv"): string[][] {
  text = text.replace(/^﻿/, ""); // a byte order mark that Excel adds
  if (kind === "txt") {
    return text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => [l]);
  }
  const first = text.split(/\r?\n/)[0];
  const sep = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

// One item per row: the chosen columns, joined with " · ". Empty cells and empty rows are skipped.
export function tableItems(rows: string[][], columns: number[], hasHeader: boolean): string[] {
  return (hasHeader ? rows.slice(1) : rows)
    .map((r) =>
      columns
        .map((c) => (r[c] ?? "").replace(/\s*\r?\n\s*/g, " ").trim())
        .filter(Boolean)
        .join(" · "),
    )
    .filter(Boolean);
}
