# Ranzenverwaltung und Messeauswahl – Etappe 1

Stand: 26.11.2026. Umsetzung ausschließlich im Handzettel-Projekt. Keine produktive Bereitstellung und keine Änderungen im separaten Messebestellsystem.

## Lokale Vorschau

- Verwaltung: http://127.0.0.1:4337/admin/ranzen
- Auswahl: http://127.0.0.1:4337/ranzenmesse
- Anmeldung: vorhandener **Handzettel-Administratorzugang**. Im vorhandenen Projekt gibt es keine separate Mitarbeiterrolle. Dieser Auftrag legt kein neues Konto und keine Tablet-PIN an.
- Start nach einem Neustart: im Projekt `npm run ranzen:start`.
- Nach Quellcodeänderungen zuerst `npm run ranzen:build`, anschließend den eigenen Vorschauprozess neu starten.
- Automatisierte Browserprüfung getrennt auf Port 4338: `node scripts/ranzen-preview.mjs start --test`, dann `npm run ranzen:e2e`.

Die Vorschau läuft aus einer separaten Kopie unter .ranzen-preview/runtime. Der Starter übernimmt ausschließlich Benutzername/Passwort der vorhandenen Anmeldung, erzeugt einen eigenen lokalen Sitzungsschlüssel und setzt eine lokale PostgreSQL-Datenbank. Produktionskonfiguration, Supabase-Service-Schlüssel, SMTP-, Zahlungs- und Rechnungszugänge werden nicht übernommen. Die Supabase-Adresse alter, hier unbenutzter Shop-APIs zeigt absichtlich auf einen nicht erreichbaren Loopback-Port. .ranzen-preview ist von Git, Typecheck und Lint ausgeschlossen.

Die Vorschau bindet an 127.0.0.1. Das ist der Test auf diesem PC und noch keine für physische Tablets erreichbare Bereitstellung. Eine vollständige Offline-Synchronisierung ist nicht Bestandteil dieser Etappe.

## Bedienung

1. Unter **Marken & Modelle** eine Marke und ein Modell anlegen. Beide Ebenen bei geprüfter Verfügbarkeit aktivieren.
2. **Artikel & Designs → Neues Ranzenset / Design**: Marke/Modell, Bezeichnung, Motiv, eindeutige SKU, Europreis, Beschreibung und Bild pflegen.
3. Tatsächlichen Setinhalt zeilenweise eintragen und fachlich bestätigen. „5-teilig“ allein genügt nicht. Bereits enthaltene Patches hier aufführen.
4. Lieferbarkeit bestätigen und Design aktivieren. Bei Importen Quellenbefunde prüfen und vorhandene Sperrfelder mit einem Prüfvermerk klären.
5. **Neues Zubehör**: eigenen Preis und SKU pflegen. Ausdrückliche Zuordnung zum Modell oder einzelnen Designs wählen. Namen/Motive erzeugen keine automatische Kompatibilität.
6. In der Ranzenauswahl ein Design auswählen, Setinhalt prüfen, Set und gegebenenfalls Zubehör hinzufügen. Mengen und Positionen sind änderbar.
7. **Entwurf speichern** speichert zentral. **Neuer Vorgang** beginnt einen eigenen Warenkorb. **Gespeicherte Entwürfe öffnen** zeigt die letzten 100 Entwürfe dieses Browsers/Kontos.
8. Entfallenes Modell unter **Marken & Modelle → Modell deaktivieren** ausblenden. Einzelne Designs separat deaktivieren. Historische Entwürfe behalten Bezeichnungen, SKU, Setinhalt und Preise.

Ein Set hat genau einen Preis; seine Bestandteile werden nicht zusätzlich berechnet. Zubehör ist eine eigene bezahlte Position. Beim Duplizieren entstehen eine neue interne ID, eine leere SKU und ein inaktiver Entwurf. SKU-Dubletten werden unabhängig von Groß-/Kleinschreibung abgewiesen.

## Quellenübernahme

Unveränderte Kopien aus dem Messebestellsystem unter data/ranzen:

- BSS_Messe_Artikel_Pruefliste.csv
- BSS_Messe_Codex_Import_Hinweise.md
- source-review.json mit vorhandenen Varianten-/Matrixbefunden.

120 Prüfpositionen ergeben 118 inaktive Entwürfe (94 Sets, 24 Zubehörpositionen) und zwei ausgeschlossene Schul-/Zuckertüten als Quellenvermerke. School Mood/Schoolmood ist grundsätzlich aus der Auswahl ausgeschlossen. Zwölf Sperrfelder aus der Quellenprüfung bleiben als Befund erhalten.

Historische Preise und Vorlagenartikelnummern stehen ausschließlich im Quellenbereich. Die importierten Verkaufspreise bleiben leer, SKU ungeklärt, Marken/Modelle/Designs zunächst inaktiv. Es werden keine tatsächlichen Bestandteile, Produktbilder, aktuelle Lieferbarkeit oder Zubehörzuordnungen erfunden. Diese Angaben fehlen und müssen fachlich ergänzt werden.

Der Import bietet Vorschau, CSV-Vorlage und bewusste Übernahme. Stabile Importkennungen verhindern Wiederholungsdubletten. Bekannte Einträge werden übersprungen; manuelle Änderungen und Deaktivierungen bleiben erhalten. Für spätere eigene CSV-Dateien die Import-ID dauerhaft beibehalten. Aktuelle Preise werden bewusst nur in der Verwaltung freigegeben.

## Wiederverwendete und ergänzte Technik

Wiederverwendet: bestehende Administratoranmeldung, signierte HTTPOnly-Sitzung, Audit-Identität, Login/Logout, BSS-Logo, Gestaltung und Next.js-App-Router. Der normale Schulshop-Warenkorb bleibt unverändert.

Die vorhandenen Tabellen school_products und school_prepared_carts bilden weder Modell/Design/Kompatibilität noch den hier isolierten Entwurfsprozess passend ab. Letztere sind bereits mit Kunden-, Rechnungs- und Checkoutabläufen verbunden. Deshalb drei additive Tabellen:

- school_ranzen_catalog: atomar validierter Katalog mit Marken, Modellen, Designs, Kompatibilität, Quellen und Revisionsnummer.
- school_ranzen_drafts: konto- und browserbezogene Entwürfe mit unveränderlichen Positions-Snapshots und Revisionsprüfung.
- school_ranzen_images: authentifiziert geladene, neu kodierte WebP-Bilder. Upload nur PNG/JPEG/WebP, Größen-/Pixelgrenzen, keine SVG-Ausführung.

Jede neue API prüft die vorhandene Anmeldung serverseitig; Schreibzugriffe zusätzlich den Origin. RLS ist auf allen drei Tabellen aktiv, keine Rechte für PUBLIC/anon/authenticated; eng begrenzte serverseitige Service-Role-Rechte ohne DELETE. Keine Trigger, Fremdschlüssel oder Schreibzugriffe auf Geschäftstabellen. Katalog und Entwürfe verwenden optimistische Revisionsprüfungen gegen unbemerktes Überschreiben.

Eine zufällige Browserkennung trennt Tablets auch bei derselben Anmeldung. Sie ist keine zusätzliche Gerätefreischaltung. Lokale Entwürfe verwenden eigene Speicherkennungen und bleiben nach Reload erhalten; zentrale Speicherung wird ausdrücklich angezeigt. Keine Kundendaten in die interne Entwurfsbezeichnung eingeben. Browserdaten zu löschen entfernt die lokale Zuordnung zu den gespeicherten Entwürfen; sie werden dadurch nicht aus der Datenbank gelöscht. Veraltetes Speichern desselben zentralen Entwurfs führt zu einem Konflikt statt Überschreiben.

## Datenbankstatus

Migration: supabase/migrations/20261126085640_ranzen_catalog_and_drafts.sql.

Ausschließlich in separaten lokalen PGlite/PostgreSQL-Datenbanken ausgeführt. Manuelle Vorschau: .ranzen-preview/db; Browserprüfung: .ranzen-preview/e2e-db; SQL-Integrationstests: temporäre In-Memory-Datenbank. Synthetische Testprodukte erscheinen nicht im manuellen oder produktiven Sortiment.

Für Supabase ist die Migration vorbereitet, **nicht auf dem produktiven Projekt ausgeführt**. Der serverseitige Supabase-Adapter ist implementiert. Eine spätere Bereitstellung braucht die autorisierte Migration in einer dafür vorgesehenen Umgebung und deren serverseitige Konfiguration. Die lokale PostgreSQL-Prüfung ersetzt keinen Test dieses gehosteten Adapters.

## Prüfungen

Abgeschlossen am 26.11.2026 in der isolierten lokalen Umgebung:

| Prüfung | Tatsächliches Ergebnis |
| --- | --- |
| Neue Fach-, Datenbank- und Warenkorbtests | 12 bestanden. Euro/Cent, SKU-Eindeutigkeit, Duplizieren, Freigaben, Kompatibilität, Snapshots, Importwiederholung, Origin-Schutz, SQL-Rechte und konkurrierende Revisionen geprüft. |
| Bestehende relevante Regressionstests | 24 bestanden: Empfehlungen, Audit-Identität, Zahlungs-Kill-Switch, Wartungsfreigaben und Rechnungs-Migrationsvertrag. |
| Playwright im Produktionsserver | 2 vollständige Szenarien bestanden (1,2 Minuten). Echte lokale Anmeldung, anonyme API-Abweisung, Marken/Modelle/Artikel, WebP-Upload, SKU-Kollision, Zubehör, Reload, vier Browserkontexte, zentrale Speicherung/Wiederöffnung, Katalogänderung mit unveränderten Snapshots sowie alter Schulshop-Warenkorb. |
| Import im Browser | 120 Positionen erkannt; 118 inaktiv und ohne Verkaufspreis/SKU; zwei Ausschlüsse. Erneuter Import erzeugt keine Dubletten und keine Aktivierung. |
| Tabletansichten | 1280 × 800 und 768 × 1024 automatisiert und anhand der erzeugten Screenshots visuell geprüft. Kein horizontaler Überlauf; geprüfte Hauptschaltflächen und Eingabefelder mindestens 56 Pixel hoch. |
| Manuelle Vorschau nach den Tests | Authentifizierte HTTP-Prüfung erfolgreich: 118 Artikel, 118 inaktiv, 118 Verkaufspreise offen, zwei Ausschlüsse und null synthetische Testartikel. |
| Typecheck | Erfolgreich; zusätzlich im endgültigen Produktionsbuild bestanden. |
| Lint des neuen Bereichs | Erfolgreich, einschließlich API, Komponenten, Domain, Skripten, Middleware und Tests. |
| Projektweiter Lint | Nicht grün: unverändert gegenüber dem vorab erfassten Bestand 154 Fehler und 3936 Warnungen. Diese liegen im bestehenden Projekt; keine pauschalen Regelabschaltungen oder fachfremden Korrekturen vorgenommen. |
| Produktionsbuild | Erfolgreich mit sämtlichen bestehenden und neuen Routen. Keine Produktionskonfiguration übernommen. |
| Änderungsprüfung | git diff --check ohne Whitespace-Fehler. Bestehende nicht eingecheckte Dateien erhalten; keine Secrets eingecheckt. |

Der Browserlauf prüft unter anderem 2 × 249,95 € Setpreis plus 39,95 € Zubehör = 539,85 €. Enthaltene Setbestandteile verursachen keinen weiteren Preis. Fremde Origins werden abgewiesen. Der Test überwacht außerdem, dass der neue Ablauf keine Checkout-, Rechnungs-, Zahlungs- oder Versand-API aufruft und keine externen Anfragen auslöst.

Die ersten Browserläufe fanden einen frühen Reiterklick vor Katalogbereitschaft sowie ungenaue Testselektoren. Reiter bleiben nun bis zur Bereitschaft gesperrt; die Tests warten auf die tatsächliche Freigabe und prüfen Auswahllisten/Speicherbestätigungen eindeutig. Der endgültige vollständige Lauf ist bestanden. Eine falsch normalisierte Loopback-Adresse wurde ebenfalls behoben, ohne fremde Origins zuzulassen.

Prüfprotokolle: tmp/ranzen-build-release-1.log, tmp/ranzen-e2e-release-4.log, tmp/ranzen-project-lint-final.log, tmp/ranzen-scoped-lint-release-1.log, tmp/ranzen-regression-final.log. Sichtprüfungen: tmp/ranzen-browser/admin-landscape.png, tablet-landscape.png und tablet-portrait.png.

Bekannte Grenzen: kein physisches Tablet geprüft; keine gehostete Supabase-Instanz migriert oder getestet. Die globale Administratorrolle des bestehenden Projekts wird wiederverwendet; eine getrennte Mitarbeiterrolle existiert dort nicht. Der Build meldet bestehende Warnungen zur Middleware-Konvention, mehreren Lockfiles und dem Tracing einer Social-Video-Route. Alte, hier unbenutzte Seiten protokollieren beim Build fehlgeschlagene Cloud-Abfragen gegen den absichtlich gesperrten lokalen Ersatz-Endpunkt; der Build endet dennoch erfolgreich. Die produktiven Shop-/Zahlungs-/Mail-Dienste wurden nicht als Testziele verwendet.

Bewusst außerhalb dieser Etappe: verbindlicher Auftrag, Druck, Kassenzahlung/Zahlungsabgleich, Warenausgabe, Kunden-/Abholmail und produktives Deployment. Die neue Oberfläche enthält keine Abschluss-, Druck- oder Versandknöpfe.

## Reproduzierbarkeit und Sicherheit der Vorschau

Der passende Chromium-Testbrowser liegt separat unter .ranzen-preview/browsers. Falls er auf einem anderen Rechner fehlt: zuerst npm run ranzen:browser:install, danach npm run ranzen:e2e. Die Browserprüfung erlaubt ausschließlich Port 4338 auf Loopback; sie verwendet keine produktiven Testkonten. Die Browsersandbox bleibt aktiviert.

RANZEN_APP_ORIGIN setzt den exakten öffentlichen Ursprung der Anwendung. Die Vorschau setzt diesen Wert passend zu 127.0.0.1 und ihrem Port. Hintergrund: NextURL normalisiert Loopback-Adressen zu localhost. Die ausdrücklich konfigurierte Adresse verhindert eine falsche CSRF-Abweisung, ohne fremde Ursprünge zu akzeptieren. Bei einer späteren Bereitstellung diesen Wert auf die tatsächliche HTTPS-Adresse setzen. Die Anmeldeweiterleitung des neuen Verwaltungsbereichs nutzt dieselbe Adresse; bestehende Anmelderegeln bleiben erhalten.

Die Originaldateien der Quellenübernahme wurden per SHA-256 verglichen; alle drei Kopien sind identisch. Auch die ursprüngliche .env.local wurde unverändert bestätigt. Vier bestehende Empfehlungsprüfungen wurden ausschließlich für vorhandene Zeilenumbrüche in ihren Quelltextmustern korrigiert; die fachlichen Prüfbedingungen und die Empfehlungsfunktion selbst bleiben unverändert.