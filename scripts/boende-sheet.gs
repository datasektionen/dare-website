/**
 * Boende ↔ Google Sheets: keeps staben's sheet and the board on
 * /dashboard/boende in step, right after each edit and every minute.
 *
 * The sheet has the say. New and changed houses and people go to the board,
 * and a form answer adds wishes to someone on it. A name written in the
 * placement tab (Boende, Person 1…) puts that person there on the board, and
 * taking it out of the sheet takes them out. Placements made on the board
 * are written into the placement tab (into empty cells; nothing of staben's
 * own is overwritten), as is the "Placerad?" column unless it's a formula.
 * Names the board can't place get a note starting with "Boendetavlan:", and
 * are linked to someone (or set aside) under ⋯ → Synka kalkylark on the board.
 *
 * Setup: on the board, ⋯ → Synka kalkylark → Kopiera skriptet (it fills in the
 * two lines below). In the sheet, Tillägg → Apps Script: paste it over
 * everything in Code.gs and save, choose `install` and press Kör, and allow
 * access. `uninstall` stops it.
 */

// biome-ignore-all lint/correctness/noUnusedVariables: Apps Script calls them by name

const BOENDE_URL = "https://xn--dre-ula.datasektionen.se/api/boende/sheet"
const BOENDE_TOKEN = ""
const NOTE = "Boendetavlan: "

function install() {
  uninstall()
  const sheet = SpreadsheetApp.getActive()
  ScriptApp.newTrigger("sync").timeBased().everyMinutes(1).create()
  ScriptApp.newTrigger("sync").forSpreadsheet(sheet).onEdit().create()
  sync()
}

function uninstall() {
  for (const trigger of ScriptApp.getProjectTriggers())
    if (trigger.getHandlerFunction() === "sync")
      ScriptApp.deleteTrigger(trigger)
}

function sync() {
  // An edit during a sync waits for it, then syncs again.
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(20000)) return
  try {
    if (!BOENDE_TOKEN)
      throw new Error("Kopiera skriptet från tavlan: ⋯ → Synka kalkylark.")
    const book = SpreadsheetApp.getActive()
    const tabs = book.getSheets().map((sheet) => ({
      name: sheet.getName(),
      values: sheet.getDataRange().getDisplayValues(),
    }))
    const response = UrlFetchApp.fetch(BOENDE_URL, {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: `Bearer ${BOENDE_TOKEN}` },
      payload: JSON.stringify({ tabs }),
      muteHttpExceptions: true,
    })
    if (response.getResponseCode() !== 200)
      throw new Error(
        `Boende svarade ${response.getResponseCode()}: ${response.getContentText().slice(0, 300)}`
      )
    const result = JSON.parse(response.getContentText())

    for (const write of result.writes) {
      const sheet = book.getSheetByName(write.tab)
      if (!sheet) continue
      const cell = sheet.getRange(write.row, write.col)
      // Formulas stay, and so does anything typed since the sync read it.
      if (cell.getFormula()) continue
      if (cell.getDisplayValue() !== write.expect) continue
      cell.setValue(write.value)
    }

    for (const name of Object.keys(result.tabs)) {
      const sheet = book.getSheetByName(name)
      if (!sheet) continue
      const range = sheet.getDataRange()
      const notes = range.getNotes()
      const wanted = {}
      for (const note of result.notes)
        if (note.tab === name)
          wanted[`${note.row}:${note.col}`] = NOTE + note.note
      let changed = false
      for (let r = 0; r < notes.length; r++)
        for (let c = 0; c < notes[r].length; c++) {
          const had = notes[r][c]
          // Only this script's own notes are changed or cleared.
          if (had && !had.startsWith(NOTE)) continue
          const next = wanted[`${r + 1}:${c + 1}`] ?? ""
          if (had !== next) {
            notes[r][c] = next
            changed = true
          }
        }
      if (changed) range.setNotes(notes)
    }

    if (result.report.length) console.log(result.report.join("\n"))
  } finally {
    lock.releaseLock()
  }
}
