type Searchable = { name: string; company_name: string | null; email: string | null; phone: string | null }

const fold = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()

const digitsOnly = (value: string) => value.replace(/\D/g, "")

// Digits with only phone punctuation around them: "+39 079", "(055)3202600", "555-0100".
// A word that also holds letters ("nothing2026") is a name or email fragment, never a phone.
const PHONE_SHAPED = /^[\d+\-().\/]+$/

/**
 * Case- and accent-insensitive match of every typed word against name, company, email and phone.
 * A phone-shaped word (digits and phone punctuation only) also matches the phone's digits alone,
 * so spaces, dashes or brackets in either side do not matter. A word mixing letters and digits
 * matches only as text. The stored phone is never changed.
 */
export function filterPromoters<T extends Searchable>(promoters: readonly T[], query: string): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...promoters]
  return promoters.filter((promoter) => {
    const haystack = fold([promoter.name, promoter.company_name, promoter.email, promoter.phone].filter(Boolean).join(" "))
    const phoneDigits = promoter.phone ? digitsOnly(promoter.phone) : ""
    return words.every((word) => {
      if (haystack.includes(word)) return true
      if (!PHONE_SHAPED.test(word)) return false
      const wordDigits = digitsOnly(word)
      return wordDigits.length > 0 && phoneDigits.includes(wordDigits)
    })
  })
}
