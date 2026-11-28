function decodeEntities(value) {
  if (!value) return "";
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export function parseNavisXML(xmlText) {
  const columnNames = [];
  const columnsSection = xmlText.match(/<columns>([\s\S]*?)<\/columns>/);
  if (columnsSection) {
    const columnRegex = /<column>([\s\S]*?)<\/column>/g;
    let match;
    while ((match = columnRegex.exec(columnsSection[1])) !== null) {
      columnNames.push(decodeEntities(match[1].trim()));
    }
  }

  const countMatch = xmlText.match(/data-table[^>]+count="(\d+)"/);
  const declaredCount = countMatch ? parseInt(countMatch[1], 10) : 0;
  const invoices = [];
  const rowsSection = xmlText.match(/<rows>([\s\S]*?)<\/rows>/);

  if (rowsSection) {
    const rowRegex = /<row[^>]*>([\s\S]*?)<\/row>/g;
    let rowMatch;
    while ((rowMatch = rowRegex.exec(rowsSection[1])) !== null) {
      const values = [];
      const fieldRegex = /<field>([\s\S]*?)<\/field>|<field\s*\/>/g;
      let fieldMatch;
      while ((fieldMatch = fieldRegex.exec(rowMatch[1])) !== null) {
        values.push(fieldMatch[1] !== undefined ? decodeEntities(fieldMatch[1].trim()) : "");
      }

      const invoice = {};
      columnNames.forEach((name, index) => {
        invoice[name] = values[index] ?? "";
      });
      invoices.push(invoice);
    }
  }

  return { invoices, count: invoices.length || declaredCount, columns: columnNames };
}
