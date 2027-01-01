declare const HB_RECEIPT_FONT: string
import { PDFDocument, rgb, PDFName, PDFString } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { brandFooter, paymentHeading, ink, accent as green, tint } from '../paymentLayout'
import QRCode from 'qrcode'
import { serviceItems, advances, domesticAccount, debtInstruction, debtNotice, describeStatement, requestAmounts, type Source } from '../../lib/statements'
import { homeberryUrl, czDate } from '../../lib/receiptText'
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
    paymentHeading(page, font, number, title)
    y = 730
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
      color: head ? tint : rgb(0.96, 0.97, 0.98),
    })
    let x = 43
    values.forEach((v, i) => {
      line(v, 9, head, x, widths[i] - 8)
      x += widths[i]
    })
    y -= 22
  }
  const qr = async (value: string, x: number, top: number, size: number) => {
    const image = await pdf.embedPng(await QRCode.toBuffer(value, { width: 500, margin: 4 }))
    page.drawImage(image, { x, y: top - size, width: size, height: size })
  }
  pdf.setTitle(title + ' · ' + number)
  if (!annual) {
    const { due, reduced } = requestAmounts(row)
    const muted = rgb(0.31, 0.4, 0.5),
      rule = rgb(0.83, 0.88, 0.92)
    const money = (v: number) =>
      v.toLocaleString('cs-CZ', {
        minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
        maximumFractionDigits: 2,
      }) + ' Kč'
    const date = (d: string) => d.split('-').reverse().map(Number).join('. ')
    const ss = row.period.slice(5, 7) + row.period.slice(0, 4)
    const label = (
      value: string,
      x: number,
      top: number,
      size: number,
      width: number,
      color = ink,
      strong = false,
      center = false,
    ) => {
      const text = value.replace(/\s+/g, ' ')
      const fit = Math.min(size, width / Math.max(0.01, font.widthOfTextAtSize(text, 1)))
      if (fit < 6) throw Error('Příliš dlouhý údaj v PDF.')
      const left = x + (center ? (width - font.widthOfTextAtSize(text, fit)) / 2 : 0)
      page.drawText(text, { x: left, y: 842 - top, size: fit, font, color })
      if (strong) page.drawText(text, { x: left + fit * 0.032, y: 842 - top, size: fit, font, color })
      return left + font.widthOfTextAtSize(text, fit)
    }
    const divider = (top: number) => {
      page.drawLine({
        start: { x: 39, y: 842 - top },
        end: { x: 556, y: 842 - top },
        color: rule,
        thickness: 1,
      })
    }
    const brand = label('home', 39, 46, 17, 90, ink, true)
    label('berry', brand, 46, 17, 90, green, true)
    label(
      number === 'NÁHLED' ? 'NÁHLED • NEPLATIT' : number,
      366,
      45,
      10,
      190,
      token ? muted : rgb(0.68, 0.27, 0.04),
      true,
      true,
    )
    const end = label('Předpis nájmu ', 39, 100, 24, 235, ink, true)
    label('na ' + title.split(' · ').pop(), end, 100, 24, 556 - end, green, true)
    label(s.unit + '   /   ' + s.tenant, 39, 127, 12, 517, muted)
    divider(148)
    label(
      row.paid ? 'Zbývá uhradit' : reduced === null ? 'Celkem k úhradě' : 'Celkem před slevou',
      39,
      169,
      10,
      185,
      muted,
    )
    label(money(due), 39, 191, 16, 190, ink, true)
    if (s.bank) {
      label('Variabilní symbol', 259, 169, 10, 150, muted)
      label(s.bank.vs, 259, 191, 13, 150, ink, true)
      label('Specifický symbol', 446, 169, 10, 110, muted)
      label(ss, 446, 191, 13, 110, ink, true)
    }
    divider(209)
    label(reduced === null ? 'Údaje k úhradě' : 'Vyberte jednu možnost úhrady', 39, 240, 14, 517, ink, true)
    const cards = reduced === null ? [due] : [reduced, due]
    for (let index = 0; index < cards.length; index++) {
      const value = cards[index]
      const discount = cards.length === 2 && index === 0
      const color = discount ? green : ink
      const x = 39 + index * 266,
        w = cards.length === 1 ? 517 : 251
      const h = s.bank ? 275 : 130
      page.drawSvgPath(
        `M14 0 H${w - 14} Q${w} 0 ${w} 14 V${h - 14} Q${w} ${h} ${w - 14} ${h} H14 Q0 ${h} 0 ${h - 14} V14 Q0 0 14 0 Z`,
        {
          x,
          y: 585,
          color: discount ? rgb(0.89, 0.97, 0.94) : rgb(0.957, 0.968, 0.98),
          borderWidth: 0.8,
          borderColor: discount ? rgb(0.29, 0.8, 0.64) : rule,
        },
      )
      const center = (v: string, t: number, size: number) =>
        label(v, x + 9, t, size, w - 18, color, true, true)
      center(discount ? 'S bonusem ' + money(row.bonus!.amount) : 'Běžná úhrada', 286, 12)
      center(money(value), 320, 25)
      center(discount ? 'Připsat do ' + date(row.bonus!.deadline) : 'Splatnost ' + date(row.due), 346, 12)
      if (s.bank && value > 0) {
        const code = paymentCode(s.bank.iban, value, s.bank.vs, ss, '', {recipient:s.owner, unit:s.unit, period:row.period})
        if (!code) throw Error('Ověřte platební údaje.')
        await qr(code, x + w / 2 - 72, 481, 144)
        label(token ? 'QR PLATBA' : 'NÁHLED • NEPLATIT', x, 521, 8, w, muted, false, true)
      }
    }
    if (!s.bank)
      label(
        'Platbu proveďte způsobem sjednaným ve smlouvě. Platební QR není přiložen.',
        39,
        420,
        11,
        517,
        muted,
      )
    label(debtNotice(s, row), 39, 557, 11, 517, ink, true)
    if (reduced !== null) {
      label(
        'Pro získání bonusu musí být celá zvýhodněná částka připsána na účet včas.',
        39,
        578,
        10,
        517,
        muted,
      )
    } else if (row.bonus?.blocked)
      label('Bonus byl pozastaven. V případě dotazů nás kontaktujte.', 39, 578, 10, 517, muted)
    const instruction = debtInstruction(s, row)
    if (instruction) label(instruction, 39, 597, 10, 517, muted)
    if (row.paid)
      label(
        'Předpis ' +
          money(row.rent + row.services) +
          '   ·   Uhrazeno ' +
          money(row.paid) +
          (s.previous?.applied ? ' (z toho z přeplatku ' + money(s.previous.applied) + ')' : '') +
          '   ·   Přiznaný bonus ' +
          money(row.bonus?.earned || 0),
        39,
        616,
        10,
        517,
        muted,
      )
    divider(630)
    label('Příjemce', 39, 650, 10, 150, muted)
    label(s.owner, 39, 671, 12, 165, ink, true)
    if (s.bank) {
      label('Číslo účtu příjemce', 218, 650, 10, 338, muted)
      label(domesticAccount(s.bank.iban), 218, 671, 12, 338, ink, true)
    }
    divider(691)
    label('Kontakt pro platby', 39, 718, 10, 330, muted)
    label(s.reply?.name || s.owner, 39, 741, 12, 330, ink, true)
    label([s.reply?.email, s.reply?.phone].filter(Boolean).join('   ·   '), 39, 763, 10, 345, muted)
    if (token) {
      const link = 'https://aplikace-v6.vercel.app/overeni#' + token
      await qr(link, 442, 143, 96)
      label('Ověřit původ dokumentu', 415, 810, 9, 150, green, true, true)
      const action = pdf.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [415, 25, 565, 143],
        Border: [0, 0, 0],
        A: { S: 'URI', URI: PDFString.of(link) },
      })
      page.node.set(PDFName.of('Annots'), pdf.context.obj([pdf.context.register(action)]))
    }
    label('Homeberry   /   ' + number, 39, 810, 9, 350, green, true)
    brandFooter(page, font, homeberryUrl)
    return Buffer.from(await pdf.save())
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
      for (const r of s.rows) table([r.period.slice(0, 7), ...group.map((c) => n(advances(r, c.name, s.items)))], size)
    }
    if (y < 150) next()
    y -= 12
    const cols = [154, 62, 70, 78, 78, 75]
    table(['Služba (Kč)', 'Spotřeba', 'Cena/j.', 'Zálohy', 'Náklady', 'Rozdíl'], cols, true)
    for (const c of year.charges)
      table([c.name, [c.quantity,c.unit].filter(Boolean).join(' '), c.price, n(c.advance), n(c.actual!), n(c.difference!)], cols)
    const flat=serviceItems(s).filter(i=>!i.include)
    if(flat.length){
      table(['Paušální služby','Předepsáno (Kč)'],[365,150],true)
      for(const i of flat)table([i.name,n(s.rows.reduce((a,r)=>a+advances(r,i.name,s.items),0))],[365,150])
    }
    for(const c of year.charges.filter(c=>c.parts?.length)){
      table([c.name,'Rozpis nákladů (Kč)'],[365,150],true)
      for(const p of c.parts!)table([p.label,n(Number(p.amount))],[365,150])
    }
    const readings=year.charges.filter(c=>c.start && c.end)
    if(readings.length){
      if(y<170)next()
      const sizes=[190,100,100,125]
      table(['Odečty','Počátek','Konec','Spotřeba'],sizes,true)
      for(const c of readings)table([c.name,c.start!,c.end!,[c.quantity,c.unit].filter(Boolean).join(' ')],sizes)
    }
    y -= 12
    if (y < 290) next()
  }
  for (const message of messages) {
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
  brandFooter(page, font, homeberryUrl)
  return Buffer.from(await pdf.save())
}
