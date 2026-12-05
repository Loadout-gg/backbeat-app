"use client"

import { Printer } from "lucide-react"
import { Button } from "@/components/ui/button"

/** Browser print only: no server PDF, no storage, no link. */
export function PrintButton() {
  return (
    <Button type="button" onClick={() => window.print()}>
      <Printer aria-hidden="true" className="size-4" />
      Print / Save as PDF
    </Button>
  )
}
