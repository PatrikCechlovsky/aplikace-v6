'use client'
import {printMessage,draftSMS,shareDocument} from '@/app/lib/shareDocument'
import React, { useEffect, useState } from 'react'
import DetailTabs from '@/app/UI/DetailTabs'
import ListView from '@/app/UI/ListView'
import { supabase } from '@/app/lib/supabaseClient'
import { getIcon, type IconKey } from '@/app/UI/icons'
import { czAmount as money, czDate, signedMessage } from '@/app/lib/receiptText'
import {
  type Source,
  type Item,
  describeStatement,
  annualResult, annualPolicy,
  serviceItems,
  advances,
  cost,
} from '@/app/lib/statements'
type Entry = {
  id: string
  subject: string
  recipient: string
  issued: string
  finished: string
  body: string
  status: string
}
type Info = { src: Source; stamp: string; history: Entry[]; from: string }
const states: Record<string, string> = {
  issued: 'Vystaveno',
  accepted: 'Přijato službou',
  pending: 'Odesílání neověřeno',
  failed: 'Chyba odeslání',
  unknown: 'Výsledek neznámý',
}
const time = (v: string) => new Date(v).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' })
export default function Statements({ id, close, monthlyOnly = false, annualOnly=false }: { annualOnly?:boolean; id: string; close: () => void; monthlyOnly?: boolean }) {
  const [info, set] = useState<Info>()
  const [tab, go] = useState(annualOnly?'Vyúčtování':'Předpis')
  const [items, update] = useState<Item[]>([])
  const [filter,search]=useState('')
  const [to, address] = useState('')
  const [error, warn] = useState('')
  const [message, tell] = useState('')
  const [busy, lock] = useState(false)
  const [revision,setRevision]=useState(false)
  const [preview,setPreview]=useState(false)
  const [pdf, display] = useState('')
  const [original,selectOriginal]=useState<Entry>()
  const [file, setFile] = useState<File>()
  const annual = tab === 'Vyúčtování'
  async function request(op: string, body: Record<string, unknown> = {}) {
    const { data } = await supabase.auth.getSession()
    if (!data.session) throw Error('Přihlaste se.')
    const res = await fetch('/api/statements', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, annual, stamp: info?.stamp, op, ...body }),
    })
    if (!res.ok) throw Error((await res.json()).error || 'Operaci nelze dokončit.')
    if (op === 'preview' || op === 'download') {
      const blob = await res.blob()
      setFile(op === 'download' ? new File([blob], 'Homeberry-' + body.ticket + '.pdf', { type:'application/pdf' }) : undefined)
      return URL.createObjectURL(blob)
    }
    return res.json()
  }
  async function refresh() {
    const i: Info = await request('read')
    setRevision(false)
    set(i)
    address(i.src.email || '')
    update(serviceItems(i.src))
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    lock(true)
    warn('')
    tell('')
    try {
      await fn()
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Operaci nelze dokončit.')
    } finally {
      lock(false)
    }
  }
  useEffect(() => {
    void run(refresh)
  }, [id])
  useEffect(
    () => () => {
      if (pdf) URL.revokeObjectURL(pdf)
    },
    [pdf],
  )
  function icon(i: IconKey, label: string, click: () => void, disabled = false) {
    return (
      <button
        type="button"
        className="common-actions__btn"
        title={label}
        aria-label={label}
        disabled={busy || disabled}
        onClick={click}
      >
        {getIcon(i)}
      </button>
    )
  }
  const back = icon('close', 'Zavřít', () => (pdf ? display('') : close()))
  if (!info)
    return (
      <section>
        {back}
        <p role="status">{error || 'Načítám…'}</p>
      </section>
    )
  const s = info.src
  const { row, messages, title } = describeStatement(s, annual)
  const saved=info.history.find(h=>h.subject?.startsWith('Předpis platby'))
  const showSaved=tab==='Předpis' && saved && !revision
  const openOriginal=(entry:Entry)=>run(async()=>{
    setPreview(false)
    selectOriginal(entry)
    display(await request('download',{ticket:entry.id}))
  })
  const b = row.bonus
  const result = annualResult(s, items)
  const dirty = JSON.stringify(items) !== JSON.stringify(serviceItems(s))
  const disable = annual ? dirty || result.incomplete : !row.valid || !row.due || row.balance <= 0
  const recipient=to.trim()
  const validRecipient=/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(recipient) && recipient.length<=254
  const tabs=annualOnly ? ['Vyúčtování','Historie'] : monthlyOnly ? ['Předpis','Historie'] : ['Předpis', ...(b ? ['Bonus'] : []), 'Vyúčtování', 'Historie']
  const body = signedMessage(
    [
      'Dobrý den,',
      annual ? title : 'zasíláme Vám předpis nájemného na ' + title.split(' · ').pop() + ' (' + s.unit + ').',
      messages.join('\n'),
      !annual && s.bank ? 'V přiloženém PDF najdete platební údaje a QR kód pro každou možnost úhrady.' : 'Podrobnosti najdete v přiloženém PDF.',
      'S pozdravem\n' + s.owner,
    ].join('\n\n'),
    s.reply,
    !annual,
  )
  const issue = (op: string) =>
    run(async () => {
      const r = await request(op, op === 'send' ? { to:recipient, confirm:true } : {})
      if (op === 'test') {
        tell('Test na vlastní e-mail · ' + states[r.state])
        return
      }
      if (op === 'preview') {
        setPreview(true)
        display(r)
        return
      }
      display('')
      go('Historie')
      tell(states[r.state])
      await refresh()
    })
  const testSelf = icon('testMail', 'Odeslat test sobě', () => issue('test'), disable || !info.from)
  return (
    <section className="detail-form__section">
      <header className="hb-document-header">
        <h3 className="detail-form__section-title">{annual?'Vyúčtování '+s.year:(revision?'Nový předpis ':'Předpis ')+row.period.slice(5,7)+'/'+row.period.slice(0,4)}</h3>
        <div className="common-actions">
          {!pdf && (
            <>
              {annual && !annualOnly &&
                icon(
                  'save',
                  'Uložit náklady a výběr služeb',
                  () =>
                    run(async () => {
                      await request('costs', { items })
                      await refresh()
                      tell('Náklady uloženy.')
                    }),
                  !dirty,
                )}
              {showSaved && saved && icon('view','Otevřít uložené PDF',()=>openOriginal(saved))}
              {showSaved && testSelf}
              {showSaved && !disable && icon(s.mailMode==='off' ? 'add' : 'email',
                s.mailMode==='off' ? 'Připravit novou verzi předpisu' : 'Připravit předpis k odeslání',()=>{
                  address(s.email || '')
                  tell('')
                  warn('')
                  setRevision(true)
                })}
              {(annual || (tab === 'Předpis' && !showSaved)) && (
                <>
                  {icon('view', 'Náhled PDF', () => issue('preview'), disable)}
                  {!annual && testSelf}
                  {icon(
                    'send',
                    annual ? 'Odeslat vyúčtování e-mailem' : 'Odeslat předpis e-mailem',
                    () => issue('send'),
                    disable || !validRecipient || !info.from || (!annual && s.mailMode==='off'),
                  )}
                </>
              )}
              {tab==='Předpis' && icon('history','Historie předpisu',()=>{
                setRevision(false)
                go('Historie')
                warn('')
                tell('')
              })}
              {(error || tab==='Historie') && icon('refresh', 'Obnovit', () => run(refresh), dirty)}
            </>
          )}
          {pdf && file && !preview && original && <>
            {icon('share','Sdílet PDF s textem nebo stáhnout',()=>void shareDocument(file,original.body||'',pdf))}
            {original.body&&icon('print','Text e-mailu · tisk nebo uložit jako PDF',()=>printMessage(original.subject,original.body))}
            {original.body&&icon('send','Připravit SMS bez přílohy',()=>draftSMS(original.body))}
          </>}
          {pdf && preview && !annual && testSelf}
          {pdf && preview && icon('download', 'Vystavit a uložit do historie', () => issue('issue'), disable)}
          {back}
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {pdf ? (
        <>
          <a href={pdf} target="_blank" rel="noreferrer">
            Otevřít PDF
          </a>
          <iframe title="Dokument" src={pdf} className="hb-document-preview" />
        </>
      ) : (
        <>
          <DetailTabs items={tabs.map(t=>({id:'statement-'+t,label:t,disabled:busy || (dirty && t!==tab)}))}
            activeId={'statement-'+tab} ariaLabel="Dokumenty předpisu"
            onChange={key=>{setRevision(false);go(key.slice('statement-'.length));warn('');tell('')}} />
          {showSaved && saved && <div className="detail-form__grid detail-form__grid--narrow">
            <label className="detail-form__field">Uložené PDF<input className="detail-form__input detail-form__input--readonly" value={saved.subject} readOnly /></label>
            <label className="detail-form__field">Vystaveno<input className="detail-form__input" value={time(saved.issued)} readOnly /></label>
            <label className="detail-form__field">Původní adresát<input className="detail-form__input detail-form__input--readonly" value={saved.recipient||'—'} readOnly /></label>
            <label className="detail-form__field">Stav<input className="detail-form__input" value={states[saved.status]} readOnly /></label>
          </div>}
          {(annual || (tab==='Předpis' && !showSaved)) && <div className="detail-form__grid detail-form__grid--narrow">
            <label className="detail-form__field">Jednotka<input className="detail-form__input" value={s.unit} readOnly /></label>
            <label className="detail-form__field">Nájemník<input className="detail-form__input" value={s.tenant} readOnly /></label>
            {!annual && <>
              <label className="detail-form__field">Zbývá uhradit<input className="detail-form__input" value={money(Math.max(0,row.balance))} readOnly /></label>
              <label className="detail-form__field">Splatnost<input className="detail-form__input" value={row.due?czDate(row.due):'—'} readOnly /></label>
              {!disable && !s.bank && <small role="status" style={{gridColumn:'1/-1'}}>Bez platebního QR. U smlouvy chybí ověřený účet nebo variabilní symbol. Předpis lze odeslat i tak.</small>}
            </>}
          </div>}
          {tab === 'Bonus' && b && (
            <form
              className="detail-form__grid detail-form__grid--narrow"
              onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                const f = new FormData(e.currentTarget)
                void run(async () => {
                  const { error } = await supabase.rpc('bonus_settings', {
                    target: id,
                    mode: 'bill',
                    settings: {
                      expected: b,
                      blocked: f.has('blocked'),
                      external: Number(f.get('external')),
                      cleared: f.get('cleared'),
                    },
                  })
                  if (error) throw Error(error.message)
                  await refresh()
                  tell('Podmínky předpisu uloženy.')
                })
              }}
            >
              <label>
                Bonus do {czDate(b.deadline)}
                <input className="detail-form__input" value={money(b.amount)} readOnly />
              </label>
              <label>
                Přiznáno
                <input className="detail-form__input" value={money(b.earned)} readOnly />
              </label>
              <label>
                <input name="blocked" type="checkbox" defaultChecked={b.blocked} /> Pozastavit bonus pro tento
                měsíc
              </label>
              {b.debt_free && (
                <>
                  <label>
                    Další dluh mimo evidované předpisy (Kč)
                    <input
                      className="detail-form__input"
                      name="external"
                      type="number"
                      step=".01"
                      min="0"
                      defaultValue={b.external}
                    />
                  </label>
                  <label>
                    Datum doplacení tohoto dluhu
                    <input
                      className="detail-form__input"
                      name="cleared"
                      type="date"
                      max={s.today}
                      defaultValue={b.cleared || ''}
                    />
                  </label>
                  <label>
                    Dluh ke kontrole nároku
                    <input className="detail-form__input" readOnly value={money(b.debt)} />
                  </label>
                </>
              )}
              <button
                type="submit"
                className="common-actions__btn"
                title="Uložit podmínky bonusu"
                disabled={busy}
              >
                {getIcon('save')}
              </button>
            </form>
          )}
          {annual && !annualOnly && (
            <>
              <div className="hb-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Měsíc',
                        ...result.charges.map((c) => c.name),
                        'Zálohy',
                        'Nájemné',
                        'Možný bonus',
                        'Přiznáno',
                        'Nájem po bonusu',
                        'Uhrazený nájem',
                        'Předpis',
                        'Uhrazeno',
                        'Rozdíl',
                        'Poslední úhrada',
                        'Smlouva',
                      ].map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {r.period.slice(0, 7)}
                          {!r.valid ? ' ⚠' : ''}
                        </td>
                        {result.charges.map((c) => (
                          <td key={c.name}>{money(advances(r, c.name, s.items))}</td>
                        ))}
                        {[
                          r.services,
                          r.rent,
                          r.bonus?.amount || 0,
                          r.bonus?.earned || 0,
                          r.rent - (r.bonus?.earned || 0),
                          r.paid === 0 ? 0 : r.balance <= 0 ? r.rent - (r.bonus?.earned || 0) : null,
                          r.balance + r.paid,
                          r.paid,
                          -r.balance,
                        ].map((n, i) => (
                          <td key={i}>{n === null ? 'Nerozděleno' : money(n)}</td>
                        ))}
                        <td>{r.last ? czDate(r.last) : '—'}</td>
                        <td>{r.contract}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="hb-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Vyúčtovat',
                        'Předepsáno',
                        'Spotřeba',
                        'Cena za jednotku',
                        'Skutečný náklad',
                        'Rozdíl',
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, k) => {
                      const c = result.charges.find((x) => x.name === item.name)
                      const change = (patch: Partial<Item>) =>
                        update(items.map((v, j) => (j === k ? { ...v, ...patch } : v)))
                      return (
                        <tr key={item.name}>
                          <td>
                            <label>
                              <input
                                type="checkbox"
                                disabled={annualPolicy(s)!=='el'} checked={item.include}
                                onChange={(e) => change({ include: e.target.checked })}
                              />
                              {item.name}
                            </label>
                          </td>
                          <td>{c ? money(c.advance) : money(s.rows.reduce((a,r)=>a+advances(r,item.name,s.items),0))}</td>
                          {(['quantity', 'price', 'cost'] as const).map((field) => (
                            <td key={field}>
                              <input
                                style={{ width: 110 }}
                                aria-label={item.name + ' ' + field}
                                type="number"
                                min="0"
                                step="any"
                                disabled={!item.include||!!item.parts?.length}
                                value={item[field]}
                                placeholder={
                                  field === 'cost' && cost(item) !== null ? String(cost(item)) : ''
                                }
                                onChange={(e) => change({ [field]: e.target.value })}
                              />
                            </td>
                          ))}
                          <td>{c?.difference != null ? money(c.difference) : '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <small>
                Rozsah zahrnuje evidované předpisy tohoto nájemníka a jednotky v roce {s.year}. Zadaný
                skutečný náklad má přednost před výpočtem ze spotřeby.
              </small>
              {dirty && <p>Uložte výběr služeb a náklady disketou.</p>}
              {result.incomplete ? (
                <p role="status">
                  Zkontrolujte schválení měsíců, součet služeb v EL a náklady vybraných služeb.
                </p>
              ) : (
                <p>
                  Saldo úhrad {money(result.paymentBalance)} · rozdíl služeb {money(result.adjustment)} ·{' '}
                  <b>
                    {result.total >= 0 ? 'Přeplatek' : 'Nedoplatek'} {money(Math.abs(result.total))}
                  </b>
                </p>
              )}
            </>
          )}
          {tab === 'Předpis' && !showSaved && disable && (
            <p>
              {row.balance <= 0
                ? 'Předpis nemá neuhrazený zůstatek.'
                : 'Zkontrolujte schválení a splatnost předpisu.'}
            </p>
          )}
          {tab==='Předpis' && s.mailMode==='off' && <p role="status">Zasílání předpisů je u smlouvy vypnuté. PDF lze uložit.</p>}
          {(annual || tab === 'Předpis') && !showSaved && !disable && (
            <div className="detail-form__grid detail-form__grid--narrow">
              <label>
                Odesílatel
                <input className="detail-form__input" readOnly value={info.from} />
              </label>
              <label>
                Odpovědi
                <input className="detail-form__input" readOnly value={s.reply.email || '—'} />
              </label>
              <label>
                {revision ? 'Adresát nového předpisu' : 'Adresát'}
                <input
                  className="detail-form__input"
                  type="email"
                  value={to}
                  onChange={(e) => address(e.target.value)}
                />
                {!validRecipient && <small role="alert">Doplňte platný e-mail adresáta.</small>}
                {!info.from && <small role="alert">Chybí nastavení odesílatele.</small>}
              </label>
              <label style={{ gridColumn: '1/-1' }}>
                Text e-mailu
                <textarea readOnly rows={12} className="detail-form__input" value={body} />
              </label>
            </div>
          )}
          {tab === 'Historie' && (
            <ListView settingsKey="Statements.history" filterValue={filter} onFilterChange={search}
              filterPlaceholder="Hledat dokument nebo adresáta" emptyText="Zatím žádné dokumenty."
              columns={['PDF','Vystaveno','Dokument','Adresát','Stav','Výsledek odeslání'].map(key=>({key,label:key,width:key==='PDF'?64:key==='Dokument'?320:188}))}
              rows={info.history.filter(h=>[h.subject,h.recipient,states[h.status],time(h.issued)].join(' ').toLowerCase().includes(filter.trim().toLowerCase())).map(h=>({
                id:h.id,data:{PDF:icon('view','Otevřít dokument',()=>openOriginal(h)),Vystaveno:time(h.issued),Dokument:<details><summary>{h.subject}</summary><p style={{whiteSpace:'pre-wrap'}}>{h.body}</p></details>,
                Adresát:h.recipient||'—',Stav:states[h.status],'Výsledek odeslání':h.finished?time(h.finished):'—'}
              }))} />
          )}
        </>
      )}
    </section>
  )
}
