import React from 'react'
import styles from './page.module.css'

const title = 'Homeberry | Jednodušší správa pronájmů'
const description = 'Předpisy nájemného, QR platby a ověření dokumentů pro nájemníky a pronajímatele.'
export const metadata = {
  title: { absolute: title },
  description,
  openGraph: { siteName: 'Homeberry', title, description, type: 'website' },
  twitter: { card: 'summary', title, description },
}

export default function Homeberry() {
  return (
    <main className={styles.page}>
      <div className={styles.wrap}>
        <header>
          <strong>
            home<span>berry</span>
          </strong>
          <a href="https://aplikace-v6.vercel.app/">Přihlásit se →</a>
        </header>
        <section>
          <div>
            <h1>
              Jednodušší
              <br />
              <span>správa pronájmů.</span>
            </h1>
            <p>
              Dostali jste předpis nájemného nebo potvrzení o platbě? Ověřte si původ dokumentu bez
              přihlášení.
            </p>
            <a className={styles.action} href="/overeni">
              Ověřit dokument →
            </a>
          </div>
          <svg viewBox="0 0 400 320" aria-hidden="true">
            <circle cx="200" cy="158" r="151" fill="#c6eee1" />
            <circle cx="301" cy="78" r="37" fill="#ffb982" />
            <path d="M56 263V142l92-78 93 78v121" fill="#fff" />
            <path d="M148 64h80l93 78v121h-80V142" fill="#72bfaf" />
            <path d="M148 64h80l93 78h-80Z" fill="#10334b" />
            <path
              d="M45 150l103-86 99 84M26 263h342"
              fill="none"
              stroke="#10334b"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <path fill="#08665d" d="M90 161h32v39H90zm76 0h38v39h-38zm-41 102v-30a21 21 0 0142 0v30" />
            <rect
              x="216"
              y="129"
              width="118"
              height="141"
              rx="13"
              fill="#fff"
              stroke="#12374d"
              strokeWidth="3"
            />
            <path
              d="M238 156h34m-34 20h72m-72 20h57"
              stroke="#72bfaf"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <circle cx="313" cy="243" r="42" fill="#00685d" />
            <path
              d="M293 244l13 13 27-29"
              fill="none"
              stroke="white"
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </section>
        <div className={styles.info}>
          <article>
            <h2>Pro nájemníky</h2>
            <p>
              V předpisu najdete částku, splatnost a údaje k platbě. Pokud máte nárok na slevu, vyberte jednu
              z uvedených možností úhrady.
            </p>
            <details>
              <summary>Jak ověřím PDF?</summary>
              <p>
                Vyberte původní PDF z e-mailu na stránce ověření. Soubor zůstane ve vašem zařízení. Při
                kontrole přes ověřovací QR kód porovnejte zobrazené údaje s dokumentem.
              </p>
            </details>
            <details>
              <summary>Co když částka nesouhlasí?</summary>
              <p>
                Před platbou se obraťte na pronajímatele nebo správce přes kontakt, který znáte ze smlouvy.
              </p>
            </details>
          </article>
          <article>
            <h2>Pro pronajímatele</h2>
            <p>
              V Homeberry propojíte smlouvy s evidenčními listy, připravíte měsíční předpisy a zaznamenáte i
              částečné úhrady.
            </p>
            <p>Po přijetí platby můžete nájemníkovi poslat ověřitelné potvrzení v PDF.</p>
          </article>
        </div>
        <footer>Homeberry · Jednodušší správa pronájmů</footer>
      </div>
    </main>
  )
}
