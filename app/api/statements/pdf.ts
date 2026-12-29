declare const HB_RECEIPT_FONT: string
import { PDFDocument, rgb, PDFName, PDFString } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import QRCode from 'qrcode'
import { advances, describeStatement, requestAmounts, type Source } from '../../lib/statements'
import { czDate, czAmount } from '../../lib/receiptText'
import { paymentCode } from '../../lib/paymentCode'
export async function makeStatement(s: Source, annual: boolean, number: string, token?: string) {
  const { title, messages, row, year } = describeStatement(s, annual)
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const font = await pdf.embedFont(Buffer.from(HB_RECEIPT_FONT, 'base64'), { subset: true })
  const green = rgb(0.02, 0.37, 0.34),
    ink = rgb(0.06, 0.14, 0.22)
  let page = pdf.addPage([595, 842]),
    y = 800
  function line(value: string, size = 11, accent = false, x = 40, w = 515) {
    const v = value.replace(/\s+/g, ' ')
    const fit = Math.min(size, (size * w) / Math.max(1, font.widthOfTextAtSize(v, size)))
    if (fit < 7) throw Error('Příliš dlouhý údaj v PDF.')
    page.drawText(v, { x, y, size: fit, font, color: accent ? green : ink })
  }
  function heading() {
    line('HOMEBERRY    /    ' + number + '    ·    ' + czDate(s.today), 10, true)
    y -= 36
    line(title, 22)
    y -= 26
    line(s.unit + '    ·    ' + s.tenant + '    /    ' + s.owner)
    y -= 28
  }
  function next() {
    page = pdf.addPage([595, 842])
    y = 800
    heading()
  }
  function table(values: string[], widths: number[], head = false) {
    if (y < 75) next()
    page.drawRectangle({
      x: 38,
      y: y - 6,
      width: 519,
      height: 20,
      color: head ? rgb(0.86, 0.95, 0.94) : rgb(0.96, 0.97, 0.98),
    })
    let x = 43
    values.forEach((v, i) => {
      line(v, 9, head, x, widths[i] - 8)
      x += widths[i]
    })
    y -= 22
  }
  heading()
  if (annual) {
    const n = (v: number) => v.toLocaleString('cs-CZ', { minimumFractionDigits: 2 })
    const widths = [60, 75, 67, 61, 65, 68, 65, 55]
    table(['Období', 'Nájem', 'Zálohy', 'Možný', 'Bonus', 'Předpis', 'Přijato', 'Rozdíl'], widths, true)
    for (const r of s.rows) {
      table(
        [
          r.period.slice(0, 7),
          ...[
            r.rent,
            r.services,
            r.bonus?.amount || 0,
            r.bonus?.earned || 0,
            r.paid + r.balance,
            r.paid,
            -r.balance,
          ].map(n),
        ],
        widths,
      )
    }
    table(
      [
        'Celkem',
        ...[
          (r: typeof row) => r.rent,
          (r: typeof row) => r.services,
          (r: typeof row) => r.bonus?.amount || 0,
          (r: typeof row) => r.bonus?.earned || 0,
          (r: typeof row) => r.paid + r.balance,
          (r: typeof row) => r.paid,
          (r: typeof row) => -r.balance,
        ].map((fn) => n(s.rows.reduce((a, r) => a + fn(r), 0))),
      ],
      widths,
      true,
    )
    for (let start = 0; start < year.charges.length; start += 5) {
      const group = year.charges.slice(start, start + 5)
      if (y < 140 + s.rows.length * 22) next()
      y -= 12
      const size = [65, ...group.map(() => Math.floor(450 / group.length))]
      table(['Zálohy', ...group.map((c) => c.name)], size, true)
      for (const r of s.rows) table([r.period.slice(0, 7), ...group.map((c) => n(advances(r, c.name)))], size)
    }
    if (y < 150) next()
    y -= 12
    const cols = [154, 62, 70, 78, 78, 75]
    table(['Služba (Kč)', 'Spotřeba', 'Cena/j.', 'Zálohy', 'Náklady', 'Rozdíl'], cols, true)
    for (const c of year.charges)
      table([c.name, c.quantity, c.price, n(c.advance), n(c.actual!), n(c.difference!)], cols)
    y -= 12
    if (y < 290) next()
  }
  for (const message of messages) {
    line(message, 12, true)
    y -= 24
  }
  const qr = async (value: string, x: number, top: number, size: number) => {
    const image = await pdf.embedPng(await QRCode.toBuffer(value, { width: 500, margin: 4 }))
    page.drawImage(image, { x, y: top - size, width: size, height: size })
  }
  if (!annual && s.bank) {
    const { due, reduced } = requestAmounts(row)
    let x = 40
    y -= 16
    for (const [label, value] of [
      ['S bonusem', reduced],
      [reduced === null ? 'K úhradě' : 'Bez bonusu', due],
    ] as const) {
      if (!value) continue
      const code = paymentCode(s.bank.iban, value, s.bank.vs)
      if (!code) throw Error('Ověřte platební údaje.')
      line(label + ' · ' + czAmount(value), 11, true, x, 245)
      await qr(code, x, y - 10, 145)
      x += 260
    }
  }
  y = 145
  if (token) {
    const link = 'https://aplikace-v6.vercel.app/overeni#' + token
    await qr(link, 38, 151, 98)
    const a = pdf.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [38, 53, 335, 151],
      Border: [0, 0, 0],
      A: { S: 'URI', URI: PDFString.of(link) },
    })
    page.node.set(PDFName.of('Annots'), pdf.context.obj([pdf.context.register(a)]))
  }
  y = 110
  line(token ? 'Ověřit původ dokumentu' : 'Náhled bez ověřovacího kódu', 11, true, 146, 390)
  y -= 19
  line('Stav k ' + czDate(s.today) + ' · částky v Kč', 10, false, 146, 390)
  return Buffer.from(await pdf.save())
}
