'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test } = require('node:test');
const excelJS = require('exceljs');
const writeXlsx = require('../lib/report/xlsx');
const { attr, content, loadParser, parseHtml } = require('../lib/html');
const { parseSitemap } = require('../lib/sitemaps');

test('finds links in document order with their text and image alt', async () => {
  await loadParser();
  const { links } = parseHtml('<a href="1"> One\n <b>link</b></a><map><area href="2"></map><template><a href="3"></a></template><a href="4"><img src="x"><img alt="Logo"></a>', { 'links': ['a', 'area'] });
  assert.deepStrictEqual(links.map((link) => attr(link, 'href')), ['1', '2', '3', '4']);
  assert.strictEqual(content(links[0]).text, 'One link');
  assert.deepStrictEqual(content(links[3]), { 'alt': 'Logo', 'text': '' });
  assert.strictEqual(attr(links[0], 'title'), undefined);
});

test('deeply nested pages don\'t overflow the stack', async () => {
  await loadParser();
  const { links } = parseHtml('<a href="1"><object>'.repeat(5000) + 'text', { 'links': ['a'] });
  assert.strictEqual(links.length, 5000);
  links.forEach(content);
});

test('reads sitemap entries', () => {
  const xml = '<urlset><!-- <url><loc>https://a.test/no</loc></url> --><url><loc> https://a.test/?a=1&amp;b=2 </loc><image:image><image:loc>https://a.test/i.png</image:loc></image:image></url>' +
    '<url><loc><![CDATA[https://a.test/c&d]]></loc></url><url><loc/></url><url><loc>https://a.test/&#233;&#xe9;</loc></url></urlset>';
  assert.deepStrictEqual(parseSitemap(xml), { 'entries': ['https://a.test/?a=1&b=2', 'https://a.test/c&d', 'https://a.test/éé'], 'isIndex': false });
  assert.deepStrictEqual(parseSitemap('<sitemapindex><sitemap><loc>https://a.test/s.xml</loc></sitemap></sitemapindex>'), { 'entries': ['https://a.test/s.xml'], 'isIndex': true });
  assert.deepStrictEqual(parseSitemap('<urlset><url><loc>https://a.test/cut-of').entries, []);
});

test('writes Excel files other programs can read', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chs-xlsx-'));
  const file = path.join(dir, 'test.xlsx');
  const bold = { 'bold': true, 'fill': 'FF1F3A5F' };
  const values = ['<b> & "quotes" 🎉', 42, '', 'control \u0007 char', 'x'.repeat(40000), '=1+1'];

  try {
    await writeXlsx([
      { 'name': 'Plain', 'rows': [[{ 'value': 'a' }]], 'widths': [10] },
      { 'filter': true, 'header': true, 'name': 'It\'s & more', 'rows': [values.map(() => ({ 'style': bold, 'value': 'Head' })), values.map((value) => ({ 'style': { 'wrap': true }, value }))], 'widths': values.map(() => 20) }
    ], file, { 'creator': 'test' });

    const workbook = new excelJS.Workbook();
    await workbook.xlsx.readFile(file);
    const sheet = workbook.getWorksheet('It\'s & more');
    const cells = values.map((_, i) => sheet.getRow(2).getCell(i + 1));
    assert.deepStrictEqual(cells.map((cell) => cell.value), ['<b> & "quotes" 🎉', 42, null, 'control  char', 'x'.repeat(32767), '=1+1']);
    assert.strictEqual(cells[0].alignment.wrapText, true);
    assert.strictEqual(sheet.getCell('A1').font.bold, true);
    assert.strictEqual(sheet.getCell('A1').fill.fgColor.argb, 'FF1F3A5F');
    assert.strictEqual(sheet.autoFilter, 'A1:F2');
    assert.strictEqual(sheet.views[0].ySplit, 1);
    assert.strictEqual(workbook.creator, 'test');
  } finally {
    fs.rmSync(dir, { 'force': true, 'recursive': true });
  }
});
