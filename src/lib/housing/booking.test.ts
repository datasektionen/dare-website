import { describe, expect, it } from "vitest"
import { matchBooking, readBooking, readStay } from "./booking"

// Shaped like the text of SkiStar's booking PDFs (codes made up).
const pdf = `Dähliehuset Åre Torg 999, Åre By
Välkommen till Åre! För att din vistelse ska bli så bra som möjligt rekommenderar vi att ladda hem
SkiStar-appen där vi har samlat information som vi tror kan vara värdefull för dig.
BOENDEDETALJER
Lägenhet på 52 kvm med plats för 2+2 personer, lägenhet med självhushåll. Två sovrum, det ena med
våningssäng och det andra med dubbelsäng.
Övrigt: 75m till skidlift - 25m till Åre Torg – Balkong (skottas ej) Hiss finns.
Adress: Årevägen 109, lägenhet 999
PORTKOD: 0000
VID ANKOMST
Om du skulle upptäcka att något är trasigt…`

describe("readBooking", () => {
  const booking = readBooking(pdf)

  it("reads the facts", () => {
    expect(booking.title).toBe("Dähliehuset Åre Torg 999")
    expect(booking.address).toBe("Årevägen 109, lägenhet 999")
    expect(booking.facts).toEqual({
      size: 52,
      bedrooms: 2,
      liftDistance: 75,
      capacity: "2+2",
    })
  })

  it("keeps the description in paragraphs", () => {
    expect(booking.details).toBe(
      "Lägenhet på 52 kvm med plats för 2+2 personer, lägenhet med självhushåll. Två sovrum, det ena med våningssäng och det andra med dubbelsäng.\nÖvrigt: 75m till skidlift - 25m till Åre Torg – Balkong (skottas ej) Hiss finns."
    )
  })

  it("never copies the door code", () => {
    expect(JSON.stringify(booking)).not.toMatch(/PORTKOD|0000/)
  })
})

// The rest of a booking, with made-up numbers and links.
const stay = `VID ANKOMST
Vänligen meddela ankomst efter kl.20:00 till oss i förväg på (+46)10 000 00 00 för att få hänvisning till
vart ni kan hämta era nycklar.
UNDER VISTELSEN
För allas trevnad ber vi dig respektera allmän nattro kl. 23–07.
Incheckning 2027-01-17 16:00 (Tidigare tillgång till boende meddelas per sms)
Nycklar hämtas i kassan på Skistarshop Exempelbacken.
GOOGLE MAPSLÄNK TILL DITT BOENDE → https://maps.example/boende
Nyckelkod: 1234
VID AVRESA
Utcheckning 2027-01-21 10:00
Avresestädning ingår på din bokning.
Det du behöver göra är:
• Töm kylskåpet.
• Ta med och släng soporna på anvisad plats.
Nycklar lämnas i drop-boxen utanför
receptionen.
Adress: Exempelvägen 1
GOOGLE MAPSLÄNK TILL UTCHECKNINGSPLATS → https://maps.example/box
Vid frågor kontakta oss.`

describe("readStay", () => {
  const facts = readStay(stay)

  it("reads arrival, keys and departure", () => {
    expect(facts).toMatchObject({
      checkIn: "2027-01-17 16:00",
      checkOut: "2027-01-21 10:00",
      keys: "Nycklar hämtas i kassan på Skistarshop Exempelbacken.",
      keyReturn:
        "Nycklar lämnas i drop-boxen utanför receptionen. Adress: Exempelvägen 1",
      mapUrl: "https://maps.example/boende",
      returnMapUrl: "https://maps.example/box",
      cleaning: "Avresestädning ingår på din bokning.",
      phone: "+46 10 000 00 00",
      stay: "För allas trevnad ber vi dig respektera allmän nattro kl. 23–07.",
      checkoutTasks: [
        "Töm kylskåpet.",
        "Ta med och släng soporna på anvisad plats.",
      ],
    })
    expect(facts.arrival).toMatch(
      /^Vänligen meddela ankomst.*nycklar\. Tidigare tillgång till boende meddelas per sms\.$/
    )
  })

  it("never copies a code", () => {
    expect(JSON.stringify(facts)).not.toMatch(/1234|kod/i)
  })
})

describe("matchBooking", () => {
  const houses = [{ name: "Dähliehuset Åre Torg 999" }, { name: "Grand 5" }]
  it("matches by title or file name", () => {
    expect(matchBooking(houses, null, "dähliehuset åre torg 999.pdf")).toBe(
      houses[0]
    )
    expect(matchBooking(houses, "Grand 5")).toBe(houses[1])
    expect(matchBooking(houses, "Grand 6")).toBeNull()
  })
})
