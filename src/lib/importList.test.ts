import { describe, expect, it } from "vitest";
import { parseTable, tableItems } from "./importList";

describe("read a .csv file", () => {
  it("reads rows and columns, with quotes, commas and line breaks inside quotes", () => {
    const text = '﻿Name,Country,Population\r\nFulani,"Niger, Mali",100\n"Tuareg ""Kel""","Line\nbreak",\n\n';
    expect(parseTable(text, "csv")).toEqual([
      ["Name", "Country", "Population"],
      ["Fulani", "Niger, Mali", "100"],
      ['Tuareg "Kel"', "Line\nbreak", ""],
    ]);
  });
  it("finds the separator: comma, semicolon, or tab", () => {
    expect(parseTable("a;b\n1;2", "csv")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseTable("a\tb\n1\t2", "csv")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("a .txt file is one item per line, with no columns", () => {
    expect(parseTable("  One, two \r\n\nThree\n", "txt")).toEqual([["One, two"], ["Three"]]);
  });
});

describe("turn rows into list items", () => {
  const rows = [["Name", "Country"], ["Fulani", "Niger"], ["Hausa", ""], ["", ""]];
  it("joins the chosen columns with ' · ' and skips empty cells and empty rows", () => {
    expect(tableItems(rows, [0, 1], true)).toEqual(["Fulani · Niger", "Hausa"]);
    expect(tableItems(rows, [1], true)).toEqual(["Niger"]);
  });
  it("keeps the first row when it is not a header", () => {
    expect(tableItems(rows, [0], false)).toEqual(["Name", "Fulani", "Hausa"]);
  });
  it("puts a line break inside a cell on one line", () => {
    expect(tableItems([["A\nB"]], [0], false)).toEqual(["A B"]);
  });
});
