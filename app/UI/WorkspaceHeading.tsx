'use client'
import React, { useEffect, useRef, useState } from 'react'
import { getIcon } from './icons'
import { createPortal } from 'react-dom'

// Legacy tiles own their headings. Mirror only the outer page title, never nested form titles.
export default function WorkspaceHeading({ fallback }: { fallback?: string }) {
  const marker = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState({ title: '', help: '', relations: false })
  const [tip, setTip] = useState(false)
  const [slot,target]=useState<Element|null>(null)
  const [wide, expand] = useState(false)
  useEffect(() => {
    const main = marker.current?.closest('.layout')?.querySelector('main.layout__content')
    if (!main) return
    let previous: Element | null = null
    let summary = ''
    function sync() {
      const title = main!.querySelector('.tile-layout__header > .tile-layout__title')
      const head = title?.parentElement
      const eligible =
        head?.parentElement?.querySelector(':scope > .tile-layout__content') &&
        !head.closest('.relation-pane__detail')
      const current = eligible && head ? head : null
      const label = current ? title?.textContent?.trim() || '' : ''
      const help = current?.querySelector('.tile-layout__description')?.textContent?.trim() || ''
      target(current?.closest('.hb-relations')?.querySelector(':scope > .tile-layout__content > nav.detail-tabs')??null)
      if (previous === current && summary === label + help) return
      previous?.removeAttribute('data-in-toolbar')
      previous = current
      summary = label + help
      if (label) current?.setAttribute('data-in-toolbar', '')
      setPage({ title: label, help, relations: !!current?.closest('.hb-relations') })
      setTip(false)
      expand(false)
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(main, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      previous?.removeAttribute('data-in-toolbar')
    }
  }, [])
  useEffect(() => {
    const root = marker.current?.closest('.layout')
    root?.toggleAttribute('data-expanded-detail', wide)
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        expand(false)
        setTip(false)
      }
    }
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('keydown', escape)
      root?.removeAttribute('data-expanded-detail')
    }
  }, [wide])
  const heading = page.title || fallback
  const box = marker.current?.getBoundingClientRect()
  return (
    <div ref={marker} className="hb-heading" hidden={!heading}>
      {heading && (
        <h1>
          <button
            type="button"
            aria-describedby={tip ? 'hb-help' : undefined}
            onMouseEnter={() => {
              if (window.matchMedia('(hover:hover)').matches) setTip(true)
            }}
            onMouseLeave={() => setTip(false)}
            onFocus={() => setTip(true)}
            onBlur={() => setTip(false)}
            onClick={() => setTip(true)}
          >
            {heading}
          </button>
        </h1>
      )}
      {page.relations && slot && createPortal(
        <button
          type="button"
          className="common-actions__btn hb-expand"
          aria-pressed={wide}
          title={wide ? 'Vrátit seznam' : 'Zvětšit detail'}
          aria-label={wide ? 'Vrátit seznam' : 'Zvětšit detail'}
          onClick={() => expand(!wide)}
        >
          {getIcon(wide?'detail-split':'detail-full')}
        </button>,slot
      )}
      {tip &&
        box &&
        createPortal(
          <div role="tooltip" id="hb-help" style={{ left: box.left, top: box.bottom + 5 }}>
            {heading}
            {page.help && <div>{page.help}</div>}
          </div>,
          document.body,
        )}
    </div>
  )
}
