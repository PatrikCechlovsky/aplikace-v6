declare const HB_RECEIPT_FONT: string
import { PDFDocument, rgb, PDFName, PDFString } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { paymentHeading, paymentSummary, ink, accent as green, tint } from '../paymentLayout'
import QRCode from 'qrcode'
import { advances, describeStatement, requestAmounts, type Source } from '../../lib/statements'
import { czDate, czAmount } from '../../lib/receiptText'
import { paymentCode } from '../../lib/paymentCode'
export async function makeStatement(s: Source, annual: boolean, number: string, token?: string) {
  const { title, messages, row, year } = describeStatement(s, annual)
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const font = await pdf.embedFont(Buffer.from(HB_RECEIPT_FONT, 'base64'), { subset: true })
  let page = pdf.addPage([595, 842]),
    y = 800
  function line(value: string, size = 11, accent = false, x = 40, w = 515) {
    const v = value.replace(/\s+/g, ' ')
    const fit = Math.min(size, (size * w) / Math.max(1, font.widthOfTextAtSize(v, size)))
    if (fit < 7) throw Error('Příliš dlouhý údaj v PDF.')
    page.drawText(v, { x, y, size: fit, font, color: accent ? green : ink })
  }
  function heading() {
    paymentHeading(page, font, number, annual ? title : title.replace('Předpis platby · ', 'Předpis nájmu na '))
    y = 730
    line(s.unit + '    ·    ' + s.tenant + '    /    ' + s.owner)
    y -= 28
    if (!annual) {
      const { due, reduced } = requestAmounts(row)
      paymentSummary(page, font, reduced === null ? 'K ÚHRADĚ' : 'K ÚHRADĚ BEZ BONUSU', czAmount(due), 'Splatnost ' + czDate(row.due))
      y = 605
    }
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
      color: head ? tint : rgb(0.96, 0.97, 0.98),
    })
    let x = 43
    values.forEach((v, i) => {
      line(v, 9, head, x, widths[i] - 8)
      x += widths[i]
    })
    y -= 22
  }
  pdf.setTitle(title + ' · ' + number)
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
  // Částky a termíny jsou už přímo u QR. Ponechat podmínky slevy a stav úhrad.
  const details = annual || !s.bank ? messages : [
    'Předpis celkem ' + czAmount(row.rent + row.services) + '   ·   Uhrazeno ' + czAmount(row.paid),
    'IBAN ' + s.bank.iban + '   ·   VS ' + s.bank.vs + '   ·   SS ' + row.period.slice(5,7) + row.period.slice(0,4),
    ...messages.filter(m => /^(Přiznaný bonus|Bonus byl|K termínu)/.test(m)),
    row.bonus?.available && row.bonus.debt_free ? 'Pro slevu vyrovnejte do termínu slevy i všechny ostatní dluhy.' : '',
    s.reply?.email ? 'Kontakt pro platby  ' + s.reply.email : '',
  ].filter(Boolean)
  for (const message of details) {
    let part = ''
    for (const word of message.split(' ')) {
      const candidate = part ? part + ' ' + word : word
      if (part && font.widthOfTextAtSize(candidate, 11) > 510) {
        line(part, 11)
        y -= 16
        part = word
      } else part = candidate
    }
    line(part, 11)
    y -= 24
  }
  const qr = async (value: string, x: number, top: number, size: number) => {
    const image = await pdf.embedPng(await QRCode.toBuffer(value, { width: 500, margin: 4 }))
    page.drawImage(image, { x, y: top - size, width: size, height: size })
  }
  if (!annual && s.bank) {
    const { due, reduced } = requestAmounts(row)
    let x = 40
    if (y < 414) throw Error('Příliš dlouhé údaje předpisu.')
    for (const [label, value] of [
      ['S bonusem', reduced],
      [reduced === null ? 'K úhradě' : 'Bez bonusu', due],
    ] as const) {
      if (!value) continue
      const code = paymentCode(s.bank.iban, value, s.bank.vs, row.period.slice(5, 7) + row.period.slice(0, 4))
      if (!code) throw Error('Ověřte platební údaje.')
      const discounted = label === 'S bonusem'
      const width = reduced === null ? 515 : 254
      page.drawRectangle({ x, y: 170, width, height: 245, color: discounted ? tint : rgb(.955,.965,.98) })
      const left = x + width / 2 - 85
      y = 390
      line(label + ' do ' + czDate(discounted ? row.bonus!.deadline : row.due), 12, discounted, left, 180)
      y -= 24
      line(czAmount(value), 18, discounted, left, 180)
      await qr(code, left, y - 10, 170)
      x += 260
    }
  }
  y = 145
  if (token) {
    const link = 'https://aplikace-v6.vercel.app/overeni#' + token
    await qr(link, 44, 154, 96)
    const a = pdf.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [44, 58, 335, 154],
      Border: [0, 0, 0],
      A: { S: 'URI', URI: PDFString.of(link) },
    })
    page.node.set(PDFName.of('Annots'), pdf.context.obj([pdf.context.register(a)]))
  }
  y = 119
  line(token ? 'Ověřit původ dokumentu' : 'Náhled bez ověřovacího kódu', 13, true, 148, 390)
  y -= 19
  line('Stav k ' + czDate(s.today) + ' · částky v Kč', 10, false, 148, 390)
  y = 46
  line('Homeberry   /   ' + number, 9, true, 48)
  return Buffer.from(await pdf.save())
}
