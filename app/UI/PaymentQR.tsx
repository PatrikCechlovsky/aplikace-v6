'use client'
import React, { useEffect, useState } from 'react'
import { paymentCode, czIban, type RentReference } from '@/app/lib/paymentCode'

export default function PaymentQR({
  account,
  amount,
  vs = '',
  ss = '',
  ks = '',
  rent,
}: {
  account: string
  amount: number
  vs?: string
  ss?: string
  ks?: string
  rent?: RentReference
}) {
  const code = paymentCode(account, amount, vs, ss, ks, rent)
  const [image, setImage] = useState({ code: '', url: '' })
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setError('')
    if (code)
      import('qrcode')
        .then((q) => q.toDataURL(code, { width: 320, errorCorrectionLevel: 'M' }))
        .then((url) => {
          if (live) setImage({ code, url })
        })
        .catch(() => {
          if (live) setError('QR se nepodařilo vytvořit.')
        })
    return () => {
      live = false
    }
  }, [code])
  if (amount <= 0) return null
  if (!code) return <small>Pro QR ověřte český účet, částku a symboly.</small>
  const text = 'K úhradě ' + amount.toLocaleString('cs-CZ') + ' Kč · ' + czIban(account) + (vs ? ' · VS ' + vs : '')
  return (
    <details>
      <summary style={{ cursor: 'pointer' }}>QR platba · {amount.toLocaleString('cs-CZ')} Kč</summary>
      <p>{text}</p>
      {image.code === code && (
        <>
          <img
            src={image.url}
            width={236}
            height={236}
            alt="QR platba"
            style={{ maxWidth: '100%', height: 'auto' }}
          />
          <div>
            <a href={image.url} download="QR-platba.png">
              Stáhnout QR
            </a>{' '}
            {typeof navigator !== 'undefined' && navigator.canShare && (
              <button
                type="button"
                className="common-actions__btn"
                onClick={async () => {
                  try {
                    const file = new File([await (await fetch(image.url)).blob()], 'QR-platba.png', {
                      type: 'image/png',
                    })
                    if (!navigator.canShare({ files: [file] })) throw Error()
                    await navigator.share({ text, files: [file] })
                  } catch {
                    setError('Pokud sdílení nefunguje, stáhněte obrázek a přiložte ho ke zprávě.')
                  }
                }}
              >
                Sdílet QR
              </button>
            )}
          </div>
        </>
      )}
      {error}
    </details>
  )
}
