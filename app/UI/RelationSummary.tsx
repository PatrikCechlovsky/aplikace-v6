import React from 'react'

export default function RelationSummary({ title, fields }: { title: string; fields: Record<string, string> }) {
  return (
    <section className="detail-form__section">
      <h3 className="detail-form__section-title">{title}</h3>
      <div className="detail-form__grid detail-form__grid--narrow">
        {Object.entries(fields).map(([label, value]) => (
          <label key={label} className="detail-form__field">
            {label}
            <input className="detail-form__input" readOnly value={value || '—'} />
          </label>
        ))}
      </div>
    </section>
  )
}
