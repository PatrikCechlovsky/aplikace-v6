import React from 'react'
import type { ListViewColumn, ListViewRow } from '../UI/ListView'
function plain(v: React.ReactNode): string {
  if (typeof v === 'number' || typeof v === 'string') return String(v)
  if (Array.isArray(v)) return v.map(plain).join(' ')
  if (React.isValidElement<{ children?: React.ReactNode }>(v))
    return plain(v.type === 'details' ? React.Children.toArray(v.props.children)[0] : v.props.children)
  return ''
}
export async function exportRows(rows: ListViewRow[], cols: ListViewColumn[], format: string, title: string) {
  const header = cols.map((c) => c.label)
  const data = rows.map((r) =>
    cols.map((c) => {
      const v = r.data[c.key],
        t = plain(v).trim()
      if (typeof v === 'number') return v
      const m = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/.exec(t)
      if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]))
      if (/^-?[\d\s]+(,\d{1,2})?\s*Kč$/.test(t)) return Number(t.replace(/[\sKč]/g, '').replace(',', '.'))
      return t
    }),
  )
  const name = 'Homeberry-' + title.replace(/[^\w-]/g, '-') + '-' + new Date().toISOString().slice(0, 10)
  const string = (v: string | number | Date) =>
    v instanceof Date
      ? v.toLocaleDateString('cs-CZ', { timeZone: 'UTC' })
      : typeof v === 'number'
        ? String(v).replace('.', ',')
        : v
  if (format === 'print') {
    const w = window.open('', '_blank')
    if (!w) throw Error()
    w.opener = null
    const esc = (v: string | number | Date) =>
      string(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    w.document.write(
      '<!doctype html><meta charset="utf-8"><title>' +
        name +
        '</title><style>@page{size:landscape}body{font:11px system-ui}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:4px}tr{break-inside:avoid}</style><h2>' +
        name +
        '</h2><table><thead><tr>' +
        header.map((t) => '<th>' + esc(t) + '</th>').join('') +
        '</tr></thead><tbody>' +
        data.map((row) => '<tr>' + row.map((v) => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('') +
        '</tbody></table>',
    )
    w.document.close()
    w.print()
    return
  }
  let blob: Blob
  if (format === 'csv') {
    blob = new Blob(
      [
        '\ufeff',
        [header, ...data]
          .map((row) =>
            row
              .map(
                (v) =>
                  '"' +
                  (typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" : '') +
                  string(v).replace(/"/g, '""') +
                  '"',
              )
              .join(';'),
          )
          .join('\r\n'),
      ],
      { type: 'text/csv;charset=utf-8' },
    )
  } else {
    const Excel = await import('exceljs')
    const book = new Excel.Workbook()
    const sheet = book.addWorksheet('Přehled', { views: [{ state: 'frozen', ySplit: 1 }] })
    sheet.addRow(header)
    sheet.addRows(data)
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } }
    sheet.getRow(1).eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF05655E' } }
    })
    sheet.columns.forEach((c, i) => {
      let width = header[i].length + 5
      c.eachCell?.((v, n) => {
        if (n === 1) return
        if (v.value instanceof Date) v.numFmt = 'dd.mm.yyyy'
        if (typeof v.value === 'number' && plain(rows[n - 2]?.data[cols[i].key]).endsWith('Kč'))
          v.numFmt = '#,##0.00 "Kč"'
        width = Math.max(width, Math.min(55, String(v.value).length + 4))
      })
      c.width = Math.max(width, 18)
    })
    blob = new Blob([await book.xlsx.writeBuffer()], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name + '.' + format
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
