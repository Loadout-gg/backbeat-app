type Searchable = { name: string; company_name: string | null; email: string | null; phone: string | null }

const fold = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()

const digitsOnly = (value: string) => value.replace(/\D/g, "")

/**
 * Case- and accent-insensitive match of every typed word against name, company, email and phone.
 * A word that holds digits also matches the phone's digits alone, so spaces, dashes or brackets
 * in either side do not matter. The stored phone is never changed.
 */
export function filterPromoters<T extends Searchable>(promoters: readonly T[], query: string): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...promoters]
  return promoters.filter((promoter) => {
    const haystack = fold([promoter.name, promoter.company_name, promoter.email, promoter.phone].filter(Boolean).join(" "))
    const phoneDigits = promoter.phone ? digitsOnly(promoter.phone) : ""
    return words.every((word) => {
      if (haystack.includes(word)) return true
      const wordDigits = digitsOnly(word)
      return wordDigits.length > 0 && phoneDigits.includes(wordDigits)
    })
  })
}
