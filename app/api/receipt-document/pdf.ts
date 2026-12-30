declare const HB_RECEIPT_FONT: string
import { brandFooter, paymentHeading, paymentSummary, ink, accent, grey } from '../paymentLayout'
import QRCode from 'qrcode'
import { PDFName, PDFString, PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { homeberryUrl, czAmount, czDate, periodLabel, methodLabel, type ReceiptSource } from '../../lib/receiptText'
export async function renderReceipt(s: ReceiptSource, num: string, issued: string, token?: string) {
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const bytes = Buffer.from(HB_RECEIPT_FONT, 'base64')
  const font = await pdf.embedFont(bytes, { subset: true })
  const page = pdf.addPage([595, 842])
  function text(value: string, x: number, y: number, size = 11, color = ink, width = 490) {
    const v = value.replace(/[\x00-\x1f]/g, ' ').replace(/[\u00a0\u202f]/g, ' ')
    const fit = Math.min(size, (size * width) / Math.max(1, font.widthOfTextAtSize(v, size)))
    if (fit < 8) throw Error('text-too-long')
    page.drawText(v, { x, y, size: fit, font, color })
  }
  pdf.setTitle('Potvrzení o přijetí platby · ' + num)
  paymentHeading(page, font, num, 'Potvrzení o přijetí platby')
  paymentSummary(page, font, 'PŘIJATÁ ČÁSTKA', czAmount(s.amount), s.kind)
  const fields = [
    ['Příjemce', s.recipient],
    ['Plátce', s.payer],
    ['Účel', 'Nájemné a zálohy na služby'],
    ['Období', periodLabel(s.period)],
    ['Nemovitost', s.property || '—'],
    ['Jednotka', s.unit],
    ['Datum přijetí', czDate(s.date)],
    ['Způsob úhrady', methodLabel(s.method)],
  ]
  fields.forEach(([label, value], i) => {
    const y = 598 - i * 48
    text(label, 40, y, 11, grey)
    text(value, 208, y, 12, ink, 339)
    page.drawLine({
      start: { x: 38, y: y - 14 },
      end: { x: 557, y: y - 14 },
      thickness: 0.5,
      color: rgb(0.83, 0.86, 0.89),
    })
  })
  text('Potvrzuji přijetí výše uvedené částky.', 48, 185, 13)
  text('Vystaveno ' + issued, 48, 162, 11, grey)
  if (token) {
    const link = 'https://aplikace-v6.vercel.app/overeni#' + token
    const qr = await pdf.embedPng(
      await QRCode.toBuffer(link, { width: 480, margin: 4, errorCorrectionLevel: 'M' }),
    )
    page.drawImage(qr, { x: 44, y: 58, width: 96, height: 96 })
    text('Ověřit původ dokumentu', 148, 119, 13, accent)
    text('Naskenujte QR nebo klikněte zde.', 148, 99, 10, grey, 180)
    text('aplikace-v6.vercel.app/overeni', 148, 82, 9, grey)
    const annotation = pdf.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [44, 58, 330, 154],
      Border: [0, 0, 0],
      A: { S: 'URI', URI: PDFString.of(link) },
    })
    page.node.set(PDFName.of('Annots'), pdf.context.obj([pdf.context.register(annotation)]))
  } else text('Ověřovací QR kód bude na vystaveném PDF.', 48, 103, 10, grey, 280)
  page.drawLine({ start: { x: 343, y: 114 }, end: { x: 547, y: 114 }, thickness: 0.6, color: grey })
  text('Podpis příjemce', 392, 96, 10, grey)
  text('Homeberry   /   ' + num, 48, 46, 9, accent)
  brandFooter(page, font, homeberryUrl)
  return Buffer.from(await pdf.save())
}
