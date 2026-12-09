import { expect, it } from "vitest"
import { filterPromoters } from "@/lib/promoter-search"

const list = [
  { id: "1", name: "Marta Rossi", company_name: "Nightwave Srl", email: "marta@example.com", phone: "+39 079 123" },
  { id: "2", name: "José Núñez", company_name: null, email: null, phone: null },
  { id: "3", name: "Luca Bianchi", company_name: "Rossi Events", email: "luca@clubs.test", phone: "555 0100" },
]
const ids = (query: string) => filterPromoters(list, query).map(item => item.id)

it("returns everything, in the same order, for an empty or blank query", () => {
  expect(ids("")).toEqual(["1", "2", "3"])
  expect(ids("   ")).toEqual(["1", "2", "3"])
})
it("matches name, company, email and phone, ignoring case", () => {
  expect(ids("MARTA")).toEqual(["1"])
  expect(ids("rossi")).toEqual(["1", "3"])
  expect(ids("clubs.test")).toEqual(["3"])
  expect(ids("079")).toEqual(["1"])
})
it("ignores accents in both the query and the data", () => {
  expect(ids("jose nunez")).toEqual(["2"])
  expect(ids("Màrta")).toEqual(["1"])
})
it("requires every typed word, in any order", () => {
  expect(ids("rossi luca")).toEqual(["3"])
  expect(ids("rossi nobody")).toEqual([])
})
it("does not change the list it is given", () => {
  const copy = [...list]
  filterPromoters(list, "marta")
  expect(list).toEqual(copy)
})

it("finds the same phone with or without spaces, dashes, brackets or a plus", () => {
  for (const query of ["+39 079 123", "+39079123", "39079123", "(079) 123", "079-123", "079123"]) {
    expect(ids(query), query).toEqual(["1"])
  }
  expect(ids("5550100")).toEqual(["3"])
  expect(ids("555-0100")).toEqual(["3"])
})
it("matches a phone typed with separators when the stored number has none", () => {
  const plain = [{ id: "9", name: "Ada", company_name: null, email: null, phone: "390791234567" }]
  expect(filterPromoters(plain, "+39 079 1234").map(item => item.id)).toEqual(["9"])
})
it("keeps the digit match to phones: digits in other fields and non-matching numbers do not leak", () => {
  const mixed = [
    { id: "a", name: "Studio 24", company_name: null, email: null, phone: "111 222" },
    { id: "b", name: "Bea", company_name: null, email: null, phone: null },
  ]
  expect(filterPromoters(mixed, "24").map(item => item.id)).toEqual(["a"])
  expect(filterPromoters(mixed, "121")).toEqual([])
  expect(filterPromoters(mixed, "999")).toEqual([])
  expect(filterPromoters(mixed, "- -")).toEqual([])
})
it("still requires every word when one is a phone fragment", () => {
  expect(ids("rossi 079")).toEqual(["1"])
  expect(ids("luca 079")).toEqual([])
  expect(ids("marta 5550")).toEqual([])
})
it("PROM-SEARCH: digits inside a name do not match an unrelated phone; formatted phones and names still match", () => {
  const promoters = [
    { id: "nord", name: "Nord", company_name: null, email: null, phone: "+39 055 320 2600" },
    { id: "sonic", name: "Sonic2026", company_name: null, email: null, phone: null },
  ]
  const found = (query: string) => filterPromoters(promoters, query).map(item => item.id)
  expect(found("Nothing2026")).toEqual([])
  expect(found("Sonic2026")).toEqual(["sonic"])
  expect(found("2026")).toEqual(["nord", "sonic"])
  expect(found("(055)3202600")).toEqual(["nord"])
  expect(found("055 320 2600")).toEqual(["nord"])
  expect(found("nord")).toEqual(["nord"])
})
