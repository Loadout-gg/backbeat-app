import type { SheetRow, SheetSection, TravelSheet } from "@/lib/travel-sheet"

function Rows({ rows }: { rows: SheetRow[] }) {
  return (
    <dl className="grid grid-cols-[minmax(8rem,12rem)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
      {rows.map(row => (
        <div key={row.label} className="contents">
          <dt className="text-muted-foreground print:text-black/70">{row.label}</dt>
          <dd className="whitespace-pre-line break-words">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Section({ section }: { section: SheetSection }) {
  return (
    <section className="break-inside-avoid space-y-2 border-t border-border pt-3 print:border-black/40" aria-label={section.title}>
      <h2 className="text-sm font-semibold tracking-wide">{section.title}</h2>
      {section.blocks.map(block => (
        <div key={block.key} className="break-inside-avoid [&+&]:mt-3 [&+&]:border-t [&+&]:border-dashed [&+&]:pt-3">
          <Rows rows={block.rows} />
        </div>
      ))}
    </section>
  )
}

/** Printable A4 travel sheet. Server-rendered from the sheet mapping only. */
export function TravelSheetView({ sheet }: { sheet: TravelSheet }) {
  return (
    <article className="travel-sheet mx-auto w-full max-w-[210mm] space-y-4 rounded-xl border border-border bg-card p-6 text-card-foreground print:max-w-none print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-wider">{sheet.title}</h1>
        <p className="text-base font-medium">{sheet.subtitle}</p>
        {sheet.statusNotice ? (
          <p className="inline-block rounded border border-destructive px-2 py-0.5 text-sm font-semibold text-destructive print:border-black print:text-black">
            {sheet.statusNotice}
          </p>
        ) : null}
      </header>
      <Section section={sheet.promoter} />
      <Section section={sheet.hotel} />
      <Section section={sheet.club} />
      <Section section={sheet.performance} />
      <section className="space-y-2 border-t border-border pt-3 print:border-black/40" aria-label={sheet.travel.title}>
        <h2 className="text-sm font-semibold tracking-wide">{sheet.travel.title}</h2>
        <table className="w-full table-fixed border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-border print:border-black/40">
              <th scope="col" className="w-[11%] py-1 pr-2 font-medium">Direction</th>
              <th scope="col" className="w-[10%] py-1 pr-2 font-medium">Mode</th>
              <th scope="col" className="w-[13%] py-1 pr-2 font-medium">Carrier</th>
              <th scope="col" className="w-[12%] py-1 pr-2 font-medium">Reference</th>
              <th scope="col" className="py-1 pr-2 font-medium">Depart</th>
              <th scope="col" className="py-1 font-medium">Arrive</th>
            </tr>
          </thead>
          <tbody>
            {sheet.travel.legs.length ? sheet.travel.legs.map(leg => (
              <tr key={leg.key} className="break-inside-avoid border-b border-border align-top print:border-black/20">
                <td className="py-1 pr-2">{leg.direction}</td>
                <td className="py-1 pr-2 break-words">{leg.mode}</td>
                <td className="py-1 pr-2 break-words">{leg.carrier}</td>
                <td className="py-1 pr-2 break-words">{leg.reference}</td>
                <td className="py-1 pr-2 break-words">{leg.depart}</td>
                <td className="py-1 break-words">{leg.arrive}</td>
              </tr>
            )) : (
              <tr><td className="py-1" colSpan={6}>—</td></tr>
            )}
          </tbody>
        </table>
        <Rows rows={sheet.travel.rows} />
      </section>
      <Section section={sheet.emergency} />
      <Section section={sheet.artistContact} />
      <footer className="border-t border-border pt-3 text-xs text-muted-foreground print:border-black/40 print:text-black/70">
        {sheet.footer}
      </footer>
    </article>
  )
}
