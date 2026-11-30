# BSS Messe – Katalogübernahme aus Bestellformularen

**Quelle:** `20261111115613.pdf` (Seiten 1–3): McNeill, Step by Step, Belmil. `20261111115629.pdf` (Seiten 1–3): Rückseiten/Kunden- und Zahlungsformular; kein zusätzlicher gesicherter Produktkatalog.

Die Datei `BSS_Messe_Artikel_Pruefliste.csv` enthält **120 Prüfpositionen**, nicht den freigegebenen Livekatalog. Der gleiche Modell-/Produktname mit verschiedenen Motiven wird als einzelne Prüfposition ausgegeben. Alle Verkaufspreise sind **nicht freigegeben**, da die Vorlage teils UVP und historische Aktionspreise nennt. Preisspalte `Vorlagenpreis EUR` dient ausschließlich zur Orientierung. `Freigabe-Verkaufspreis EUR` bleibt leer. Die alten Dokumente enthalten teilweise sperrende schwarze Matrixfelder; nicht jedes Modell-Motiv-Paar ist automatisch lieferbar. Einzelne Artikelnummern bezeichnen die Produktreihe, keine eindeutige Varianten-SKU. Für Altartikel keine heutigen Lagerbestände unterstellen.

## Codex-Arbeitsauftrag
1. Lies die im Repository vorhandene `lib/catalog.ts`, das Domänenschema, die CSV-Importlogik und die aktuellen Supabase-Tabellen. Prüfe das **tatsächliche** Importformat, insbesondere EUR/Cent, SKU-Eindeutigkeit und erforderliche Felder.
2. Importiere die Prüfliste **nicht ungeprüft in den aktiven Messekatalog**. Stelle zunächst eine separate Importvorschau bzw. eine freizugebende Entwurfs-/inaktive Katalogübernahme bereit. Die historischen UVPs dürfen niemals stillschweigend als freigegebene aktuelle Endkundenpreise verwendet werden.
3. Vergib für alle Varianten nur falls fachlich sinnvoll **interne** eindeutige SKUs (klar als intern gekennzeichnet); die gemeinsamen Artikelnummern aus den PDFs als Quellreferenz erhalten, nicht als eindeutige Varianten-SKU missbrauchen.
4. Prüfe Modell-/Motiv-Kombinationen gegen schwarze Sperrfelder und das aktuelle lieferbare Sortiment, bevor sie aktiviert werden.
5. Bilde Zubehörvarianten erst nach Prüfung der jeweiligen Matrizenzuordnung als eigene verkaufbare Artikel ab.
6. Lege erst nach Preis- und Sortimentsfreigabe echte Artikel an; anschließend Katalogversion an alle Messe-Tablets übertragen und dort vollständig offline testen.

**Hinweis:** Im aktuellen Workspace standen nur PDFs und die hochgeladene `app/admin/page.tsx` zur Verfügung, nicht `lib/catalog.ts` aus dem lokalen Codex-Projekt. Deshalb wäre die Behauptung, diese CSV sei bereits exakt importkompatibel, unbegründet.
