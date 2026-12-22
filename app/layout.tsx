import type React from "react"
import type { Metadata } from "next"

import { BackbeatAnalytics } from "@/components/backbeat-analytics"
import { ThemeProvider } from "@/components/theme-provider"
import "./globals.css"

export const metadata: Metadata = {
  title: "Backbeat",
  description: "Artist management CRM for music agencies",
  icons: {
    icon: [
      {
        url: "/icon-light-32x32.png",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/icon-dark-32x32.png",
        media: "(prefers-color-scheme: dark)",
      },
      {
        url: "/icon.svg",
        type: "image/svg+xml",
      },
    ],
    apple: "/apple-icon.png",
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
        </ThemeProvider>
        {process.env.BACKBEAT_ENV !== "development" &&
          process.env.NEXT_PUBLIC_BACKBEAT_ENV !== "development" && <BackbeatAnalytics />}
      </body>
    </html>
  )
}
