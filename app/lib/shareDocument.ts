export function printMessage(subject: string, body: string) {
  const w = window.open('', '_blank')
  if (!w) {
    window.alert('Pro tisk povolte otevření nového okna.')
    return
  }
  w.opener = null
  const d = w.document
  d.title = subject
  const style = d.createElement('style')
  style.textContent =
    '@page{size:A4;margin:22mm}body{font:11pt/1.55 system-ui;color:#172135;max-width:740px;margin:auto;overflow-wrap:anywhere}h1{font-size:16pt;border-bottom:2px solid #08786c;padding-bottom:15px}p{white-space:pre-wrap}strong{color:#08786c}'
  d.head.append(style)
  for (const [tag, value] of [
    ['strong', 'HOMEBERRY'],
    ['h1', subject],
    ['p', body],
  ]) {
    const el = d.createElement(tag)
    el.textContent = value
    d.body.append(el)
  }
  w.focus()
  w.print()
}
export async function shareDocument(file: File, text: string, url: string) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
}
export function draftSMS(body: string) {
  body=body.split('\n').filter(line=>!/v (přiloženém PDF|příloze)/i.test(line)).join('\n').replace(/\n{3,}/g,'\n\n')
  window.location.href =
    'sms:' + (/iPhone|iPad/i.test(navigator.userAgent) ? '&' : '?') + 'body=' + encodeURIComponent(body)
}
