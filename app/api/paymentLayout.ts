import { rgb, type PDFPage, type PDFFont } from 'pdf-lib'

export const ink = rgb(0.08, 0.15, 0.25)
export const accent = rgb(0.02, 0.39, 0.37)
export const grey = rgb(0.29, 0.36, 0.44)
export const tint = rgb(0.93, 0.97, 0.96)

export function paymentHeading(page: PDFPage, font: PDFFont, number: string, title: string) {
  page.drawRectangle({ x: 38, y: 812, width: 519, height: 4, color: accent })
  page.drawText('HOMEBERRY    /    ' + number, { x: 40, y: 790, size: 10, font, color: accent })
  const size = Math.min(24, 515 / font.widthOfTextAtSize(title, 1))
  page.drawText(title, { x: 40, y: 753, size, font, color: ink })
}

export function paymentSummary(page: PDFPage, font: PDFFont, label: string, amount: string, detail: string) {
  page.drawRectangle({ x: 38, y: 632, width: 519, height: 84, color: tint })
  page.drawText(label, { x: 54, y: 692, size: 10, font, color: accent })
  const size = Math.min(25, 295 / font.widthOfTextAtSize(amount, 1))
  page.drawText(amount, { x: 54, y: 652, size, font, color: ink })
  const small = Math.min(12, 180 / font.widthOfTextAtSize(detail, 1))
  page.drawText(detail, { x: 539 - font.widthOfTextAtSize(detail, small), y: 658, size: small, font, color: accent })
}
