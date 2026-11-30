# Etappe 2 – dauerhafte Ranzenaufträge

Stand: 26.11.2026. Dieser Abschnitt verbindet Kundenerfassung, aktuellen Katalogabgleich, atomare Speicherung und erneutes Öffnen. Der vollständige Browserablauf und das unveränderte Wiederöffnen nach einem echten Neustart wurden nachgewiesen.

## Vorschau und Bedienung

- Auswahl: http://127.0.0.1:4337/ranzenmesse
- Abschlussmaske: http://127.0.0.1:4337/ranzenmesse/abschluss
- Aufträge: http://127.0.0.1:4337/admin/ranzen/auftraege
- Artikelverwaltung: http://127.0.0.1:4337/admin/ranzen
- Zugang: unveränderter vorhandener Handzettel-Administratorzugang. Keine neuen Benutzer oder PINs.

Ein neues Set und Zubehör auswählen, gegebenenfalls Mengen erhöhen und „Kundenauftrag abschließen“ öffnen. Name und gültige E-Mail eingeben; Telefon und Bemerkung sind optional. Je Position die Anzahl zur Sofortmitnahme angeben; die übrige Menge ist zur späteren Abholung vorgesehen. „Zusammenstellung prüfen“ lädt aktuelle Artikelangaben und Preise. Abweichungen werden angezeigt. Erst „Angaben bestätigen und Auftrag speichern“ erzeugt den Auftrag. Nach bestätigter Speicherung öffnet sich die aus der Datenbank geladene Detailansicht. Der lokale Warenkorb wird erst dann durch einen neuen Vorgang ersetzt.

Alle neuen Aufträge haben offene Zahlung und null tatsächlich ausgegebene Mengen. Die Wahl der Sofortmitnahme bestätigt keine Ausgabe. Ein anderer unabhängiger Vorgang erhält eine neue Abschluss-ID. Bei einer unterbrochenen Antwort den offenen Speicherversuch wiederholen; ein erneuter Klick legt keinen zweiten Auftrag an. Eindeutig abgewiesene Anfragen können erneut geprüft werden. Bei einem unklaren Übertragungsfehler bleibt der genaue Übertragungsinhalt im Sitzungsspeicher dieses Browsertabs für den Retry erhalten; Kundendaten dieses offenen Versuchs werden nach erfolgreichem Abschluss daraus entfernt.

## Datenhaltung und Rechte

Die Vorschau verwendet dateibasiertes PGlite/PostgreSQL unter .ranzen-preview/db. Das ist weiterhin ein lokaler PostgreSQL-Ersatz für den gehosteten Betrieb, keine verbundene Supabase-Instanz. Die Vorschau übernimmt keine Cloud-, Rechnungs-, Zahlungs- oder Mailzugänge. Ihr Startbefehl bleibt npm run ranzen:start; nach Änderungen zuerst npm run ranzen:build.

Neue Migration: supabase/migrations/20261126135914_ranzen_orders.sql. Sie ergänzt school_ranzen_orders und drei eng begrenzte SQL-Funktionen. Auftrag, Kundendaten, Positionen und feste Artikel-/Preis-Snapshots bilden gemeinsam einen JSONB-Datensatz; ein einzelnes transaktionales Insert kann keine halben Positionen hinterlassen. Interne UUID und Abschluss-ID sind getrennt; die Abschluss-ID besitzt einen UNIQUE-Constraint. Die menschenlesbare Nummer basiert auf einer eindeutigen datenbankseitigen Identity-Sequenz. Ihre Darstellung wird bei längeren Nummern nicht abgeschnitten. Nummernlücken nach abgelehnten Inserts sind möglich und fachlich unschädlich.

Eine Transaktionssperre serialisiert gleichzeitige Abschlüsse mit derselben ID. Ein Hash der normalisierten Nutzdaten prüft Wiederholungen. Abweichende Inhalte werden abgelehnt. Die aktuelle Katalogrevision wird innerhalb derselben Transaktion unter Zeilensperre geprüft. Ein bereits gespeicherter identischer Abschluss wird auch nach späteren Katalogänderungen wieder zurückgegeben.

RLS ist aktiv. PUBLIC, anon und authenticated erhalten keine Tabellen- oder Funktionsrechte. Die serverseitige service_role erhält ausschließlich die erforderlichen SELECT-/INSERT-, Sequenz- und Funktionsrechte; keine UPDATE-/DELETE-Rechte auf Aufträge. Funktionen verwenden SECURITY INVOKER. Jede neue HTTP-Schnittstelle prüft die vorhandene Administrator-Sitzung; Schreibzugriffe zusätzlich den Origin. Kundendaten werden nicht öffentlich gecacht. Die bestehende Anwendung hat keine separate Mitarbeiterrolle: berechtigte Administratoren können die Ranzenaufträge gemeinsam lesen.

Die lokale Migration läuft beim Start nur, wenn die Auftragstabelle fehlt, und dann innerhalb einer Transaktion. Vorhandene Aufträge werden beim Neustart weder initialisiert noch überschrieben. Die Migration ist für PostgreSQL/Supabase vorbereitet; sie wurde nicht auf einer gehosteten Datenbank ausgeführt. Gehostete RPC-/Berechtigungs- und Mehrinstanztests stehen aus. Die SQL-Regeln selbst werden mit echtem lokalem PostgreSQL-Code in PGlite geprüft.

## Isolierte Testartikel

Der idempotente Helfer scripts/ranzen-orders-fixture.mjs ist auf die lokalen Ports 4337/4338 und einen ausdrücklich als lokale Testumgebung markierten Server beschränkt. Er ergänzt unter „TEST Ranzenaufträge“ ausschließlich:

- TEST Ranzenset, TEST Sterne: 249,95 Euro.
- TEST Sporttasche: 39,95 Euro, ausdrücklich dem Testmodell zugeordnet.
- TEST Zusatzpatch: 14,95 Euro, ausdrücklich dem Testmodell zugeordnet.

Alle Angaben und Preise sind synthetisch und kein tatsächliches BSS-Angebot. Die 118 historischen Importentwürfe bleiben inaktiv und ohne freigegebene Preise. School Mood sowie Schul-/Zuckertüten bleiben ausgeschlossen. Die Tests legen ausschließlich klar bezeichnete TEST-Kunden mit example.invalid-Adressen an; keine E-Mails werden versandt.

## Prüfungen

- Standalone-Typecheck nach Anschluss von API und Oberfläche bestanden; endgültige Prüfung zusätzlich im Produktionsbuild.
- 17 relevante Ranzen-/Warenkorb-/Fachtests bestanden, einschließlich aktueller Preise, deaktivierter Artikel und geteilter Mengen.
- Dateibasierter SQL-Integrationstest: parallele Wiederholungen, unterschiedliche Nummern, abweichende Nutzdaten, abgelehnte Inserts ohne Teilauftrag, verweigerte anonyme Rechte und unveränderte Daten nach Datenbank-Neuöffnung bestanden. Auch Nummern oberhalb von 99.999.999 bleiben vollständig und eindeutig.
- Lint des geänderten Bereichs bestanden. Ein gefundener React-Effect-Lintfehler wurde behoben.
- Die bekannten projektweiten Altlasten aus Etappe 1 betragen 154 Lintfehler und 3936 Warnungen. Ein vollständig sauberer Gesamtprojekt-Lint wird nicht behauptet.

### Durchgeführte Nachweise

42 automatisierte Tests bestanden: 17 Ranzen-/Warenkorb-/Fachtests, ein dateibasierter SQL-Integrationstest mit mehreren Prüfungen sowie 24 bestehende relevante Schulshop-Regressionsprüfungen. Protokolle: tmp/ranzen-orders-regression.log, tmp/ranzen-orders-db-final.log und tmp/ranzen-orders-existing-regressions.log.

Der echte Browserablauf erstellte RZ-00000001 (interne ID ecf8d930-a4a8-41dd-9996-2686ec6b219c) mit TEST Kunde – isolierter Praxistest und ranzen-test@example.invalid. Zwei TEST Ranzensets, eine TEST Sporttasche und ein TEST Zusatzpatch ergeben 554,80 Euro. Ein Set ist zur Sofortmitnahme und eines zur Abholung vorgesehen; das Zubehör zur Abholung. Zahlung offen, sämtliche tatsächlich ausgegebenen Mengen null.

Bestanden: Erstellung über die echte Oberfläche, Detailansicht nach Neuladen, vier identische Wiederholungen, vier gleichzeitig gesendete Abschlüsse mit derselben neuen ID, vier unabhängige eindeutige Nummern, Ablehnung abweichender Nutzdaten, ungültiger Mengen, veralteter Bestätigung und deaktivierter Artikel. Gespeicherte Artikel-/Preis-Snapshots blieben nach einer Testkatalogänderung unverändert. Anonyme Zugriffe wurden mit 401 und fremde Schreib-Origins mit 403 abgewiesen. Protokoll: tmp/ranzen-orders-browser-1.log.

Die eigene Vorschau wurde tatsächlich beendet und mit derselben dateibasierten Datenbank neu gestartet. Danach wurde genau RZ-00000001 aus der Datenbank geladen, vollständig mit dem vorher gespeicherten Datensatz verglichen und im Browser erneut geladen. Bestanden; Protokoll: tmp/ranzen-orders-restart-2.log. Der erste Versuch hatte lediglich das zu kurze Browser-Testzeitlimit von fünf Sekunden überschritten; für den Kaltstart wurde es auf 90 Sekunden erhöht. Die Oberfläche zeigt währenddessen einen Ladehinweis.

Die lokale Migration 20261126135914_ranzen_orders.sql wurde in der manuellen Vorschau und in isolierten temporären Integrationstest-Datenbanken ausgeführt. Keine gehostete Migration, kein produktiver Datenimport und kein Mailversand.

Finaler Produktionsbuild inklusive TypeScript erfolgreich (Exit 0; tmp/ranzen-orders-build-final.log). Der Lint aller geänderten Bereiche und die erneute Prüfung der letzten UI-Anpassungen bestanden; git diff --check ebenfalls. Die projektweiten Lintzahlen oben stammen aus Etappe 1 und wurden in diesem Durchlauf nicht neu erhoben.

Die endgültige Vorschau läuft auf Port 4337. Login liefert HTTP 200. Auch nach diesem weiteren echten Neustart wurden RZ-00000001 und sämtliche gespeicherten Felder unverändert geprüft und die Seite erneut geladen (Exit 0; tmp/ranzen-orders-restart-final.log). Bildschirmnachweis: tmp/ranzen-order-detail.png. Auftragsdetail: http://127.0.0.1:4337/admin/ranzen/auftraege?id=ecf8d930-a4a8-41dd-9996-2686ec6b219c.

Abschließende lesende API-Kontrolle: 121 Artikel insgesamt, davon 118 historische Importentwürfe weiterhin inaktiv und ohne Preis sowie drei synthetische TEST-Artikel. Sechs ausschließlich synthetische Testaufträge mit example.invalid-Adresse, alle unbezahlt. Für manuelle Tests die Marke TEST Ranzenaufträge wählen und ausschließlich TEST-Kundennamen sowie example.invalid-Adressen verwenden.

Bekannte nicht blockierende Build-/Startwarnungen betreffen mehrere Lockfiles, die bestehende Middleware-Konvention und Dateitracing einer vorhandenen Social-Video-Route. Die Ranzen-Seiten wurden erfolgreich gebaut und im Browser geprüft. Keine Aussage über einen gehosteten Produktionsbetrieb.

## Erneut geprüft am 30.11.2026

Die isolierte Vorschau auf Port 4337 wurde neu gebaut. Chromiums vollständiger Abschlussablauf erzeugte den synthetischen Auftrag RZ-00000034 mit 554,80 Euro. Neuladen, wiederholte und gleichzeitige Abschlüsse, eindeutige Nummern sowie die Ablehnung ungültiger Mengen, veralteter Preise und deaktivierter Artikel wurden erneut geprüft.

Die Navigation aus der Ranzenverwaltung lädt beim Wechsel von der Auftragsliste zu einem Auftrag gezielt die Detaildaten. Nach einem weiteren echten Neustart der korrigierten Vorschau wurde RZ-00000034 über die Auftragsliste geöffnet, mit dem zuvor gespeicherten vollständigen Datensatz verglichen und erneut im Browser geladen. Die Vorschau verwendet weiter dieselbe dateibasierte Datenbank. Die Auftragsmigration wurde in der temporären Integrationstest-Datenbank ausgeführt. Die bereits migrierte Vorschau verwendete ihr vorhandenes Schema.

18 Ranzen-Tests, Typecheck, Produktionsbuild und der Ranzen-Lint bestanden. Der projektweite Lint meldete erneut 154 Fehler und 3936 Warnungen. Eine lesende Kontrolle bestätigte 118 ungeprüfte, inaktive und unbepreiste Importentwürfe. Protokolle: `tmp/ranzen-orders-browser-20261130.log`, `tmp/ranzen-orders-restart-20261130-final.log`, `tmp/ranzen-build-20261130.log` und `tmp/ranzen-lint-project-20261130.log`.

## A4-Bestellschein und Nachdruck

Die Auftragsdetailseite der lokalen Vorschau bietet „Bestellschein drucken“ und „Nachdruck“. Beide öffnen eine geschützte Druckansicht. „Drucken oder als PDF speichern“ ruft den Browserdruck auf. Der Bestellschein lädt den gespeicherten Auftrag serverseitig bei jedem Seitenaufruf. Artikel, Setinhalte, Preise und Beträge stammen aus dem gespeicherten Auftrag. Der Nachdruck übernimmt Auftragsdatum und Nummer und trägt sichtbar „Nachdruck“. Das Dokument zeigt die geplanten Übergabemengen und die bestätigte Ausgabe getrennt. Der handschriftliche Kassenvermerk wirkt sich ausschließlich auf den Papierbeleg aus.

Das Drucklayout verwendet A4 hochkant. Auf Folgeseiten wiederholt es Auftragsnummer und Tabellenspalten. Jede Zeile zum Setinhalt führt die zugehörige Position. Die Händlerdaten stammen aus der vorhandenen Verkäuferkonfiguration, das Logo aus dem vorhandenen Bildbestand.

In Chromium geprüft wurden RZ-00000034 mit 554,80 Euro und RZ-00000067 mit 1.679,40 Euro, acht Preispositionen, langen Texten und 44 enthaltenen Setbestandteilen. Der mehrseitige Beleg blieb nach einer späteren Änderung von Preis und Setinhalt im synthetischen Katalog unverändert. Die PDFs unter `output/ranzen/druckpruefung/` wurden gerastert, auf allen sieben Seiten visuell geprüft und per Textextraktion kontrolliert. Original und Nachdruck des kurzen Auftrags umfassen je eine Seite. Der lange Auftrag umfasst fünf Seiten.

Die Druckansicht und der Nachdruck erfordern die bestehende Anmeldung. Der Browsertest prüfte den verweigerten anonymen Zugriff, das erneute Laden und den unveränderten Datenbestand. Die Vorschau von Chrome wurde zusätzlich geöffnet und über „Abbrechen“ geschlossen. Nach `afterprint` waren sämtliche gespeicherten Aufträge unverändert. Der Druckaufruf ist rein lesend und startet keinen Rechnungs-, Zahlungs-, Übergabe- oder Mailvorgang. Prüfprotokolle: `tmp/ranzen-druck-browser.log` und `tmp/ranzen-druck-chrome-dialog.log`.

18 Ranzen-Tests, Typecheck, Produktionsbuild und Lint der Druckänderungen bestanden. Der erneut ausgeführte projektweite Lint bestätigte 154 bestehende Fehler und 3936 Warnungen. Die 118 historischen Importentwürfe blieben ungeprüft, inaktiv und unbepreist.

## Zahlungsabgleich, Ausgabe und Abholung

Die [Auftragsverwaltung](http://127.0.0.1:4337/admin/ranzen/auftraege) durchsucht Auftragsnummer und Kundenname. Der Statusfilter unterscheidet offenen Zahlungsabgleich, bestätigte Zahlung, ausstehende Ware, Abholbereitschaft und vollständige Ausgabe. Die Vorschau zeigt bis zu 200 Treffer je Suche.

- [RZ-00000116 · Messe](http://127.0.0.1:4337/admin/ranzen/auftraege?id=b20bb2a9-5972-4b69-ad33-ae083775edd8) enthält ein TEST Ranzenset für 249,95 Euro. Nach Belegabgleich „Zahlung bestätigen“, optional mit Bonnummer. Die Ausgabe einzeln speichern oder bei vollständig erfolgter Zahlung und Mitnahme beide Tatsachen gemeinsam mit „Bezahlt und vollständig ausgehändigt“ bestätigen.
- [RZ-00000117 · Gemischter Auftrag](http://127.0.0.1:4337/admin/ranzen/auftraege?id=77756ae1-114f-473b-b508-e1156a6410b6) enthält drei TEST Ranzensets und eine TEST Sporttasche für 789,80 Euro. Zuerst ein Set als Messeausgabe erfassen. Der Zahlungsabgleich kann später folgen. Über „Abholware bereitlegen“ zwei Sets und die Tasche nach Eingang zuordnen. Die Abholung kann in mehreren Schritten bestätigt werden.

Beide Übungsaufträge sind synthetisch und zum Ausprobieren im Ausgangsstand. Die Detailseite zeigt bestellte, geplante, ausgegebene, fehlende und bereitliegende Mengen je Verkaufsposition. Setbestandteile bleiben Bestandteile der einen Verkaufsposition. Unter „Erfassung korrigieren“ können Administratoren eine Zahlungsbestätigung mit Begründung aufheben und Mengen korrigieren. Die Historie zeigt ursprüngliche und korrigierte Werte, Benutzer und Zeitpunkt. Eine Korrektur veranlasst keine Geldrückzahlung.

Die lokal ausgeführte Migration `20261130111233_ranzen_order_management.sql` ergänzt den Bearbeitungsstand und die Revision neben den unveränderten Auftragsdaten. Sie legt eine Historientabelle mit eindeutigen Aktions-IDs an. Der Schreibvorgang sperrt den betroffenen Auftrag und speichert Status und Historie in einer Transaktion. Identische Übertragungswiederholungen zählen nur einmal, abweichende Wiederverwendung wird abgelehnt. Bei einer veralteten Revision lädt die Oberfläche den aktuellen Stand. Die vorhandene Administratorsitzung bestimmt den Benutzer. Anonyme und allgemeine angemeldete Datenbankrollen haben keinen Zugriff auf die Verwaltungsfunktionen. Der Datenbankdienst kann die Historie ergänzen, aber keine Historieneinträge und keine ursprünglichen Artikeldaten ändern.

Der Chromium- und Schnittstellentest verwendete die synthetischen Aufträge RZ-00000112 bis RZ-00000115. Geprüft wurden getrennte Zahlung und Ausgabe, Ausgabe bei offenem Zahlungsabgleich, die gemeinsame Aktion, Teilbereitstellung und Teilabholung, Wiederholungen und parallele Änderungen, Überausgabe, beide Korrekturarten, Suche, Berechtigungen, Neuladen und Bestellschein/Nachdruck mit den gespeicherten Zuständen. Nach einem echten Neustart wurden die vier Aufträge samt vollständiger Historie unverändert geladen. Alle 118 Importentwürfe blieben inaktiv, ungeprüft und ohne Preis. Prüfprotokolle: `tmp/ranzen-management-browser.log`, `tmp/ranzen-management-restart.log` und `tmp/ranzen-management-db-rights.log`.

18 Ranzen-Tests, Typecheck, Produktionsbuild und Lint der geänderten Bereiche bestanden. Die zuletzt für das Gesamtprojekt ermittelten Lint-Altlasten betragen 154 Fehler und 3936 Warnungen.

## Bestellbestätigung und Abholbenachrichtigung

Unter „Kundennachrichten“ auf der Auftragsdetailseite stehen Status, letzte Versuche, Fehler, Versandhistorie und die vollständige HTML- und Textvorschau. [RZ-00000133](http://127.0.0.1:4337/admin/ranzen/auftraege?id=16b9a6e8-8a8a-4d84-ac80-bc0a8fe4e423) zeigt beide Nachrichten nach gemischter Übergabe und Teilabholung. Die Abholnachricht enthält nur das eine noch bereitliegende Set. [RZ-00000134](http://127.0.0.1:4337/admin/ranzen/auftraege?id=54aca312-c7f5-47f9-bb11-55a47a36f907) zeigt die Bestellbestätigung nach vollständiger Sofortmitnahme.

Die Migration `20261130135618_ranzen_mail.sql` ergänzt eine geschützte PostgreSQL-Warteschlange. Die bestätigte Zahlung und ihr erstes Bestellbestätigungsereignis werden in derselben Transaktion gespeichert. Die Migration erzeugt keine Ereignisse für bereits bezahlte Aufträge. „Kunden benachrichtigen“ legt die erste Abholbenachrichtigung bewusst an, sobald Zahlung und vollständige Bereitstellung vorliegen und Abholmengen ausstehen. Ein partieller eindeutiger Index schützt die erste Nachricht pro Auftrag und Art. Eine ausdrücklich angelegte erneute Zusendung erhält eine eigene ID mit Quelle, Grund, Benutzer und Zeitpunkt.

Der Serverjob `GET /api/cron/ranzen-mail` verarbeitet bis zu drei Ereignisse pro Aufruf. Er verwendet eine exklusive Reservierung pro Ereignis und prüft den aktuellen Auftrag unmittelbar vor der Übergabe. Eine zwischenzeitlich entfallene Voraussetzung hält die Nachricht zurück. Nach Beginn der SMTP-Übergabe lässt sich eine bereits angenommene Nachricht technisch nicht zurückholen. Ihre gespeicherte Versandhistorie bleibt auch nach einer Korrektur erhalten.

Bei einer eindeutigen Ablehnung kann ein Administrator dieselbe Nachricht gezielt wiederholen. Bei einer unklaren SMTP-Antwort oder einer abgelaufenen Reservierung erfolgt keine automatische Wiederholung. Die Annahme oder Ablehnung kann nach Prüfung beim Versanddienst mit Begründung dokumentiert werden. Die stabile SMTP-Message-ID hilft bei der Zuordnung. SMTP garantiert damit keine Entdoppelung. „An Versanddienst übergeben“ ist eine Annahmebestätigung des Dienstes. Die Zustellung im Postfach wird separat betrachtet.

Der SMTP-Pfad verwendet die bestehende Nodemailer-Konfiguration mit dem konfigurierten Absender, den zentralen Händlerdaten und dem vorhandenen Logo als eingebettetem Bild. Der normale Schulshop verwendet seine bisherigen Versandpfade. Port 4337 erzwingt den Vorschaumodus. Dort angelegte Ereignisse werden nie vom Versandjob übernommen. Der eigene lokale Testadapter auf Port 4338 startet mit `node scripts/ranzen-preview.mjs start --mail-test` und verwendet eine separate Datenbank und synthetische Adressen. Er simuliert die Annahme, Ablehnung und unklare Antwort ohne Netzwerkversand.

### Geprüft

- Chromium auf Port 4337: keine Bestellbestätigung bei offener Zahlung, genau ein Ereignis bei Zahlung und bei paralleler gemeinsamer Aktion, keine Abholnachricht bei Sofortmitnahme oder nur teilweiser Bereitstellung, Bereitstellung vor Zahlung, Abholung in Teilmengen, HTML- und Textfassung, Vorschau ohne Versandversuch, Schutz vor anonymem Zugriff und fremder Origin.
- Port 4338: drei wartende Nachrichten überstanden einen echten Neustart. Geprüft wurden parallele Jobaufrufe, erfolgreiche simulierte Annahme, eindeutige Ablehnung mit zulässiger Wiederholung, unklare Antwort mit gesperrter Wiederholung und dokumentierter Klärung, gewollte erneute Zusendung sowie das Zurückhalten nach Korrektur. Eine bereits simuliert übergebene Nachricht blieb in der Historie erhalten.
- PostgreSQL/PGlite: Rechte, atomare Erzeugung, erneute Übertragung, einmalige Freigabe je Reservierung und Übergang einer abgelaufenen Reservierung zu „Versandstatus unklar“. 18 Ranzen-Tests, Typecheck, Produktionsbuild, Lint der geänderten Dateien und erneutes Laden der Verwaltungs-Testaufträge bestanden. Die zuletzt für das Gesamtprojekt gemeldeten Altlasten betragen 154 Lintfehler und 3936 Warnungen.

Prüfprotokolle liegen unter `tmp/ranzen-mail-browser-preview.log`, `tmp/ranzen-mail-browser-enqueue.log`, `tmp/ranzen-mail-browser-process.log` und `tmp/ranzen-mail-db.log`.

### Gehosteter Versand

Für den gehosteten Betrieb stehen die Anwendung der Migration, die Prüfung der vorhandenen SMTP- und Absenderkonfiguration, das ausdrückliche Setzen von `RANZEN_MAIL_MODE=smtp` und ein periodischer Aufruf des geschützten Jobs aus. Der Scheduler sendet den Bearer-Schlüssel aus `RANZEN_MAIL_CRON_SECRET` oder alternativ `CRON_SECRET`. Bei Verwendung des automatischen Vercel-Cron-Headers muss der Job `CRON_SECRET` verwenden. Die lokale Prüfung umfasst Vorschau und Testadapter. Es gab keinen echten SMTP-Versand, kein produktives Deployment und keinen physischen Drucktest.

## Gehosteter Test

Die getrennte Staging-Datenbank, die gehosteten Migrationen, die HTTPS-Adresse und die Abnahme mit vier Browserkontexten sind im [gehosteten Test](RANZENMESSE_GEHOSTETER_TEST.md) dokumentiert.
