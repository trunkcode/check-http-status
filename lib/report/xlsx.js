'use strict';

const fs = require('fs');
const zlib = require('zlib');

// Minimal .xlsx writer: text and number cells, column widths and a few styles.
const MAX_CELL_LENGTH = 32767;
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

const CRC_TABLE = Array.from({ 'length': 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const ENTITIES = { '"': '&quot;', '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const escapeXml = (value) => String(value)
  // Characters XML doesn't allow, even escaped.
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/["&<>]/g, (char) => ENTITIES[char]);

// 1 → A, 27 → AA.
function columnName(number) {
  let name = '';
  for (let n = number; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + (n - 1) % 26) + name;
  }
  return name;
}

function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;

  for (const [name, content] of files) {
    const nameBytes = Buffer.from(name);
    const data = Buffer.from(content);
    const packed = zlib.deflateRawSync(data);

    // Version, flags, method (deflate), time, date (1980-01-01), checksum and sizes.
    const info = Buffer.alloc(26);
    info.writeUInt16LE(20, 0);
    info.writeUInt16LE(0x0800, 2);
    info.writeUInt16LE(8, 4);
    info.writeUInt16LE(0x21, 8);
    info.writeUInt32LE(crc32(data), 10);
    info.writeUInt32LE(packed.length, 14);
    info.writeUInt32LE(data.length, 18);
    info.writeUInt16LE(nameBytes.length, 22);

    const position = Buffer.alloc(14);
    position.writeUInt32LE(offset, 10);
    parts.push(Buffer.from('PK\x03\x04'), info, nameBytes, packed);
    directory.push(Buffer.from('PK\x01\x02\x14\x00'), info, position, nameBytes);
    offset += 4 + info.length + nameBytes.length + packed.length;
  }

  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, index, end]);
}

// Collects the cell styles in use; style 0 is the default.
function createStyles() {
  const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>'];
  // Excel reserves the first two fills.
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const formats = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const known = new Map();
  const add = (list, xml) => (list.includes(xml) ? list.indexOf(xml) : list.push(xml) - 1);

  return {
    'id': ({ bold = false, color = '', fill = '', wrap = false } = {}) => {
      const key = [bold, color, fill, wrap].join();
      if (!known.has(key)) {
        const font = add(fonts, `<font>${bold ? '<b/>' : ''}<sz val="11"/>${color ? `<color rgb="${color}"/>` : ''}<name val="Calibri"/></font>`);
        const background = fill ? add(fills, `<fill><patternFill patternType="solid"><fgColor rgb="${fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
        known.set(key, add(formats, `<xf numFmtId="0" fontId="${font}" fillId="${background}" borderId="0" xfId="0"` +
          `${font ? ' applyFont="1"' : ''}${background ? ' applyFill="1"' : ''}` +
          (wrap ? ' applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' : '/>')));
      }

      return known.get(key);
    },
    'xml': () => `${XML}<styleSheet xmlns="${MAIN}">` +
      `<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills>` +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${formats.length}">${formats.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  };
}

function cellXml(reference, { value, style }, styles) {
  const attributes = `r="${reference}" s="${styles.id(style)}"`;
  if (value === '' || value === null || value === undefined) {
    return `<c ${attributes}/>`;
  } else if (typeof value === 'number') {
    return `<c ${attributes}><v>${value}</v></c>`;
  }

  // Excel reads _x0041_ as "A", so escape the first underscore of text that looks like that.
  const text = String(value).slice(0, MAX_CELL_LENGTH).replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_');
  return `<c ${attributes} t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
}

const filterRange = ({ rows, widths }) => ['A', 1, columnName(widths.length), rows.length];

function sheetXml(sheet, styles) {
  const rows = sheet.rows.map((cells, r) => `<row r="${r + 1}">${cells.map((cell, c) => cellXml(columnName(c + 1) + (r + 1), cell, styles)).join('')}</row>`);
  const [fromColumn, fromRow, toColumn, toRow] = filterRange(sheet);

  return `${XML}<worksheet xmlns="${MAIN}">` +
    (sheet.header ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '') +
    `<cols>${sheet.widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${rows.join('')}</sheetData>` +
    (sheet.filter ? `<autoFilter ref="${fromColumn}${fromRow}:${toColumn}${toRow}"/>` : '') +
    '</worksheet>';
}

/**
 * Writes sheets of `{ name, widths, rows, header, filter }`. Rows are arrays of
 * `{ value, style }`; `header` freezes the first row, `filter` adds an AutoFilter.
 */
async function writeXlsx(sheets, file, { creator }) {
  const styles = createStyles();
  const now = new Date().toISOString();
  const relation = (id, type, target) => `<Relationship Id="rId${id}" Type="${type}" Target="${target}"/>`;
  const filters = sheets.flatMap((sheet, i) => {
    const [fromColumn, fromRow, toColumn, toRow] = filterRange(sheet);
    return sheet.filter ? [`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${escapeXml(sheet.name.replace(/'/g, '\'\''))}'!$${fromColumn}$${fromRow}:$${toColumn}$${toRow}</definedName>`] : [];
  });
  const worksheets = sheets.map((sheet, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sheet, styles)]);

  await fs.promises.writeFile(file, zip([
    ['[Content_Types].xml', `${XML}<Types xmlns="${PACKAGE}/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      `<Override PartName="/xl/workbook.xml" ContentType="${CONTENT_TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${CONTENT_TYPE}.styles+xml"/>` +
      worksheets.map(([name]) => `<Override PartName="/${name}" ContentType="${CONTENT_TYPE}.worksheet+xml"/>`).join('') +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>'],
    ['_rels/.rels', `${XML}<Relationships xmlns="${PACKAGE}/relationships">${relation(1, `${RELATIONS}/officeDocument`, 'xl/workbook.xml')}` +
      `${relation(2, `${PACKAGE}/relationships/metadata/core-properties`, 'docProps/core.xml')}</Relationships>`],
    ['docProps/core.xml', `${XML}<cp:coreProperties xmlns:cp="${PACKAGE}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
      `<dc:creator>${escapeXml(creator)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`],
    ['xl/workbook.xml', `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets>` +
      sheets.map((sheet, i) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
      `</sheets>${filters.length ? `<definedNames>${filters.join('')}</definedNames>` : ''}</workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${PACKAGE}/relationships">` +
      sheets.map((_, i) => relation(i + 1, `${RELATIONS}/worksheet`, `worksheets/sheet${i + 1}.xml`)).join('') +
      `${relation(sheets.length + 1, `${RELATIONS}/styles`, 'styles.xml')}</Relationships>`],
    ['xl/styles.xml', styles.xml()],
    ...worksheets
  ]));
}

module.exports = writeXlsx;
