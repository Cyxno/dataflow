# Smart Import Detection — Audit (Fase A)

Datum: 2026-12-15 · Basis: `main` @ 0.7.0 (9325a88) · Methode: code-trace +
reproductie met synthetische XLSX/CSV-fixtures door de bestaande pipeline
(`parseXlsxSheet(sparse→dense)` → `guessHasHeader` → `splitHeader`).

## 1. Pipeline zoals ze is

```
bestandsselectie (App/Home)
  → ImportWizard.svelte (detect.ts: formaatdetectie)
  → adapter.probe() / adapter.parse()      (formats/*-adapter.ts)
      XLSX: xlsx-import.ts (fflate + XML-tokenizer, per werkblad)
      ODS:  formats/ods-import.ts (fflate, content.xml-tokenizer)
      CSV/TSV: csv.ts (PapaParse)           JSON/XML: flatten.ts
  → splitHeader(rows, hasHeader)  ← header = altijd rij 0, hasHeader uit
                                    guessHasHeader(rows[0], rows[1])
  → App.buildDataset (import-build.ts: detectType per kolom)
  → workbook-state (IndexedDB/localStorage ongewijzigd)
```

Preview: `ImportWizard.svelte` toont per formaat een tabelpreview met
labels + eerste 8 datarijen; XLSX single-mode heeft werkbladkeuze +
hasHeader-checkbox; CSV heeft delimiter + hasHeader-checkbox + profielen.

## 2. Bewezen bugs (gereproduceerd)

| # | Scenario | Huidig gedrag | Verwacht |
|---|----------|---------------|----------|
| B1 | Headers in rij 3 (titel + lege rij) | `guessHasHeader=false`; titel, lege rij én headers worden data met `Column 1/2` | Headers in rij 3 herkennen, titel overslaan |
| B2 | Headers in rij 5 onder metadata (3 regels) | Rij 1-metadata wordt abusievelijk "header" (`Rapportage/Q4`), echte headers worden data | Metadata overslaan, rij 5 als header |
| B3 | Samengevoegde titelrij (A1:C1) + headers rij 2 | Merge wordt genegeerd; titel wordt datarij met `Column`-labels | Titelrij overslaan, rij 2 als header |
| B4 | Dubbele kolomnamen rij 1 (`Naam, Naam`) | `guessHasHeader=false` (uniekheidseis) → headers worden data | Herkennen als header; dedupe (`Naam`, `Naam (2)`) bestaat al in `splitHeader` maar wordt nooit bereikt |
| B5 | Leidende lege kolommen (data vanaf kolom C) | 2 spookkolommen `Column 1/2`; header-guess faalt (`allText`/`unique` op lege cellen) | Bounds trimmen tot kolom C |
| B6 | Twee tabellen op één werkblad | Tweede tabel (incl. eigen headers) wordt in eerste tabel gemengd als datarijen | Blokken scheiden; gebruiker kiest |
| B7 | CSV met titels vóór de header (zelfde als B1) | Zelfde faalmodus als B1 | Zelfde als B1 |
| B8 | Titelrij direct boven headers (rij 1 titel, rij 2 headers, geen lege rij) | `guessHasHeader=false` (lege cellen in rij 1) → alles data | Rij 1 als titel herkennen, rij 2 als header |

Normale gevallen (headers rij 1, all-text kolommen, BOM-CSV) werken correct
— de nieuwe detectie mag deze niet verslechteren (regressie-eis).

## 3. Bewezen-by-code risico's (niet apart gereproduceerd, wel getest in Fase E)

- **R1 — `MAX_ROWS`-val (XLSX):** `parseSheetFromFiles` gooit de *hele*
  import weg zodra een `<row r> > 1_000_000` voorkomt — óók als die rij
  uitsluitend opgemaakte lege cellen bevat (Excel-max is 1.048.576).
  Een groot opgemaakt bereik onderaan kan zo een valide tabel bovenaan
  onleesbaar maken.
- **R2 — Geheugen door opgemaakte cellen:** elke `<row>` met cellen
  (ook waarde-loze) wordt in de sparse map bewaard; pas daarna wordt op
  waarde getrimd. Bestanden met styling over honderdduizenden rijen
  bouwen eerst een enorme sparse map. Waarde-loze rijen zijn voor de
  dense output overbodig (interne lege rijen worden toch als `''`
  gematerialiseerd) en kunnen direct worden overgeslagen + geteld.
- **R3 — "Leeg"-meldingen zijn niet-onderscheidend:** een werkblad met
  alleen opmaak, een volledig leeg werkblad en een werkblad met alleen
  formules-zonder-cache leveren alle drie `rows=[]` op; de UI toont
  generiek `xlsx.emptySheet`/`csv.emptyFile` zonder vervolgstap.
- **R4 — XLSX merged ranges worden niet geparseerd** (`<mergeCells>`
  wordt genegeerd). Waarde staat alleen in de TL-cel; dat is veilig
  (geen duplicatie) maar detectie kan titel-merges niet herkennen en
  de gebruiker krijgt geen diagnose bij merges ín de data.
- **R5 — ODS:** zelfde header-probleem als XLSX (rij 0-veronderstelling
  in adapter). ODS-parse bewaart merges alleen als teller, niet als
  ranges. `number-rows-repeated`/`-columns-repeated` voor lege
  bereiken worden correct niet gematerialiseerd (goed).
- **R6 — CSV/TSV:** leidende lege regels blijven als `['']`-rijen
  staan; `guessHasHeader` kijkt alleen naar rij 0/1. Delimiterdetectie,
  BOM en encoding (`decodeCsvBytes` in profiles) zijn verder in orde.

## 4. Format-matrix (huidige staat)

| Formaat | Parser | Headerlogica | Status |
|---------|--------|--------------|--------|
| XLSX/XLSM | `xlsx-import.ts` (eigen XML-tokenizer, cached formulewaarden) | rij 0 + `guessHasHeader` | B1–B6, R1–R4 |
| ODS | `ods-import.ts` (eigen tokenizer, type-hints) | rij 0 + `guessHasHeader` | B1–B5-analoog, R5 |
| CSV | PapaParse (`csv.ts`) | rij 0 + `guessHasHeader` | B7, R6 |
| TSV | idem, vaste tab | idem | idem |
| JSON | `json-adapter.ts` + `flatten.ts` | n.v.t. (recordkeuze) | ongewijzigd |
| XML | `xml-adapter.ts` | n.v.t. (recordkeuze) | ongewijzigd |

## 5. Ontbrekend

- Herbruikbare detectielaag (nu: twee functies in `csv.ts`, alleen rij 0/1).
- Confidence-score en uitleg-signalen; geen "onzeker → gebruiker kiest".
- Handmatige headerrij-/blokkkeuze in preview (alleen checkbox aan/uit).
- Merged-range-informatie vanuit parsers naar detectie/UI.
- Onderscheidende leeg-meldingen (leeg vs alleen-opmaak vs formules-zonder-cache).
- Synthetische fixtures voor rapportstructuren (bestaande tests dekken
  alleen nette tabellen vanaf rij 1).

## 6. Implementatievolgorde (Fasen B–E)

1. **Engine** `src/lib/formats/smart-import.ts` (puur, DOM-vrij):
   bounds-trim → header-kandidaat scoring (fill/text/uniek/typecontrast/
   consistentie/breedte/merge-titelstraf) → confidence → blokdetectie
   (lege-scheiding + eigen headerkandidaat) → `applyDetection` met
   overrides. `splitHeaderAt` in `csv.ts` als gedeelde sanitatie.
2. **Parsers:** XLSX `mergeCells` parsen + waarde-loze rijen overslaan
   (R1/R2) + `styledCells`-teller; ODS merge-ranges exporteren.
3. **Adapters:** XLSX/ODS/CSV/TSV gebruiken engine; nieuwe opties
   `headerRow` (1-based, `0` = geen header), `blockIndex`, bestaande
   `hasHeader` blijft werken (true = eerste inhoudsrij). Detectie-
   metadata additief op `ImportSheetResult.detection`. Import-all:
   elk blok een eigen werkbladresultaat.
4. **Preview-UX:** detectiepaneel (werkblad, bereik, headerrij, eerste
   datarij, kolommen/rijen, confidence), headerrij-select, blok-select,
   specifieke leeg-meldingen. Bestaande testids blijven.
5. **Tests:** 23 scenario's uit de opdracht als synthetische fixtures
   (handgemaakte XLSX-XML zoals `xlsx-import.test.ts`, ODS-content.xml,
   CSV-tekst) + engine-unittests + E2E voor de flow.
6. **Validatie/release:** `pnpm check`, `pnpm test`, `pnpm build`,
   E2E, Docker-smoke via bestaande GHCR-workflow; versie 0.8.0
   (minor: nieuwe functionaliteit, compatibel) → deploy op Unraid.
