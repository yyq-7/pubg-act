const fs = require("fs");
const XLSX = require("xlsx");

function exportRowsToCsv(filePath, columns, rows) {
  const lines = [
    columns.map(escapeCsvValue).join(","),
    ...rows.map((row) => columns.map((column) => escapeCsvValue(row[column] ?? "")).join(","))
  ];
  fs.writeFileSync(filePath, `\ufeff${lines.join("\n")}`, "utf8");
}

function exportRowsToXlsx(filePath, columns, rows) {
  const sheetRows = rows.map((row) => {
    const nextRow = {};
    for (const column of columns) {
      nextRow[column] = row[column] ?? "";
    }
    return nextRow;
  });

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(sheetRows, { header: columns });
  XLSX.utils.book_append_sheet(workbook, worksheet, "Records");
  XLSX.writeFile(workbook, filePath);
}

function escapeCsvValue(value) {
  const text = String(value ?? "");
  if (text.includes(",") || text.includes("\n") || text.includes("\"")) {
    return `"${text.replace(/"/g, "\"\"")}"`;
  }
  return text;
}

module.exports = {
  exportRowsToCsv,
  exportRowsToXlsx
};
