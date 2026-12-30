import { SUPPORT_LINK_HREF, SUPPORT_LINK_LABEL } from "@/lib/support"

/** The single support link (target: lib/support.ts, placeholder until Alberto decides). */
export function SupportLink({ className = "" }: { className?: string }) {
  return (
    <a href={SUPPORT_LINK_HREF} rel="noreferrer" className={`text-sm underline underline-offset-4 ${className}`.trim()}>
      {SUPPORT_LINK_LABEL}
    </a>
  )
}
