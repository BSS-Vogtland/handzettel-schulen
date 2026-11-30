# Ranzenmesse – gehosteter Test

## Umgebungen

| Umgebung | Zuordnung |
| --- | --- |
| Lokal | Loopback-Port 4337 und isolierte PGlite-Datei |
| Gehostete Testdatenbank | Supabase `handzettel-schulen-staging`, Referenz `wkyhbghuzhhsnpnyqmml`, Region `eu-west-2` |
| Produktiver Shop | Vercel-Projekt `handzettel-schulen`, GitHub `BSS-Vogtland/handzettel-schulen`, Branch `main`, Supabase `Handzettel-Schulen.de` |

Der Preview-Arbeitsbranch heißt `preview/ranzenmesse-hosted`. Der Build verlangt für Vercel Preview die explizite Staging-Konfiguration. Die Vorschau erlaubt die Ranzenstrecken, Anmeldung und den geschützten Mailjob. Die Staging-Datenbank ist vom produktiven Projekt getrennt.

## Gehostete Migrationen

Die vier SQL-Dateien wurden einzeln im vorher leeren Staging-Projekt ausgeführt. Die Supabase-Migrationshistorie verwendet die Zeitstempel der gehosteten Anwendung.

| SQL-Datei im Repository | Gehostete Version |
| --- | --- |
| `20261126085640_ranzen_catalog_and_drafts.sql` | `20261130142645` |
| `20261126135914_ranzen_orders.sql` | `20261130142653` |
| `20261130111233_ranzen_order_management.sql` | `20261130142658` |
| `20261130135618_ranzen_mail.sql` | `20261130142704` |

Die Ranzenmigrationen benötigen keine Schulshop- oder Auth-Kundentabellen. Bilddateien der Ranzenpositionen liegen in der geschützten Ranzen-Bildtabelle. Die reguläre Anwendungsanmeldung verwendet den vorhandenen serverseitig geprüften Administratorzugang.

## Preview-Konfiguration

Nur dem Preview-Branch zuordnen: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` und `SUPABASE_SERVICE_ROLE_KEY` aus dem geprüften Staging-Projekt, einen separaten Test-Administratorzugang mit `ADMIN_USER`, `ADMIN_PASSWORD` und `ADMIN_SESSION_SECRET`, `RANZEN_HOSTED_TEST=1`, `RANZEN_MAIL_MODE=preview` und `RANZEN_MAIL_CRON_SECRET`. Vercel akzeptiert die branchspezifischen Variablen erst, nachdem der Git-Branch remote existiert. Der erste Build ohne diese Werte bricht mit der Staging-Konfigurationsmeldung ab.

Die GitHub-CLI-Anmeldung meldete einen ungültigen gespeicherten Token. Der vorhandene Git-Zugang konnte den Preview-Branch veröffentlichen. Vercel CLI 54.20.0 war für das vorhandene Projekt angemeldet. Supabase CLI 3.4.0 konnte die Schlüssel des explizit angegebenen Staging-Projekts abrufen und an Vercel übergeben. Schlüsselwerte wurden nicht protokolliert.

## HTTPS und Anmeldung

- [Auswahl](https://handzettel-schulen-git-preview-ranzenmesse-hosted-marius7.vercel.app/ranzenmesse)
- [Ranzenverwaltung](https://handzettel-schulen-git-preview-ranzenmesse-hosted-marius7.vercel.app/admin/ranzen)
- [Auftragsverwaltung](https://handzettel-schulen-git-preview-ranzenmesse-hosted-marius7.vercel.app/admin/ranzen/auftraege)
- [Synthetischer Auftrag RZ-00000001](https://handzettel-schulen-git-preview-ranzenmesse-hosted-marius7.vercel.app/admin/ranzen/auftraege?id=636da2b8-43f1-4a85-8fc3-f895d1c9cfff)

Auf jedem Tablet zuerst über Vercel Authentication mit einem Konto anmelden, das Zugang zu diesem Projekt hat. Danach folgt die Anwendung mit dem Testkonto `ranzenmesse-test`. Das Testpasswort liegt lokal in der ignorierten Datei `.ranzen-preview/hosted-test-login.json`. Für die automatisierten Browser wurde der bestehende plattformeigene Automationszugang genutzt. Die Anwendung verlangte in jedem Browserkontext weiterhin ihre reguläre Anmeldung.

## Gehostete Abnahme

Auf der ersten erfolgreichen Bereitstellung `handzettel-schulen-d854utp41-marius7.vercel.app` legten vier getrennte Chromium-Kontexte parallel die Aufträge RZ-00000001 bis RZ-00000004 an. Die getrennten Warenkörbe enthielten zwei bis fünf Sets und je eine Test-Sporttasche. Wiederholte Abschlussanfragen lieferten denselben Auftrag. Ein zweiter Browser öffnete RZ-00000001, sah Bestellschein und Nachdruck, bestätigte die Zahlung und die Messeausgabe eines Sets, stellte Set und Tasche bereit, prüfte beide Mailvorschauen und bestätigte die Abholung. Bei konkurrierenden Änderungen akzeptierte der Server genau eine und meldete die andere als veraltet. Eine neue Sitzung las den vollständigen Auftrag mit Historie erneut.

Der Bild-Upload speicherte ein synthetisches Bild in Staging. Ein zweiter Browser lud es, und Chromium dekodierte es in allen vier Kontexten. Unangemeldete Auftrags-, Mail- und Katalogabrufe erhielten HTTP 401. Die Druckansicht leitete zur Anmeldung weiter. RLS ist für alle sechs Ranzen-Tabellen aktiv. Die Staging-Datenbank enthält synthetische Artikel und Aufträge. Historische Importentwürfe wurden dort nicht übernommen oder freigegeben. 18 lokale Ranzen-Tests, Typecheck, der lokale Produktionsbuild, der gehostete Preview-Build und Lint der Ranzen-Dateien bestanden.

Auf der zweiten Bereitstellung `handzettel-schulen-kafpzp0so-marius7.vercel.app` und über den stabilen Branch-Link wurden alle vier Aufträge samt Historie und beide Mailereignisse von RZ-00000001 unverändert gelesen. Staging enthielt vier Aufträge, vier Verwaltungsaktionen, ein Testbild und zwei Mailereignisse mit insgesamt null Versandversuchen. Die Browserkontexte waren voneinander getrennt. Die Prüfung auf physischen Tablets steht aus. Lokale Nachweise liegen in `tmp/ranzen-hosted-browser.log`, `tmp/ranzen-hosted-redeploy.log` und `tmp/ranzen-hosted-alias.log`.

## Mailjob und Folgeschritte

`GET /api/cron/ranzen-mail` wurde unabhängig von einer geöffneten Auftragsseite aufgerufen. Ohne Bearer-Schlüssel antwortete der Server mit HTTP 401, berechtigt mit HTTP 200 und `mode: "preview"`. In diesem Modus entstehen direkt Vorschauereignisse und keine versandfähigen wartenden Einträge. Zwei Vorschauereignisse und null externe Versandversuche wurden geprüft.

Der vorhandene Vercel-Tarif ist Pro. Vercel Cron erlaubt dort Minutenintervalle für Produktionsbereitstellungen. Auf dieser Preview ist keine Zeitplanung aktiv. Für eine spätere Staging-Prüfung sind die Erweiterungen `pg_cron`, `pg_net` und `supabase_vault` im vorhandenen Supabase-Projekt verfügbar. Damit kommt ein periodischer HTTP-Aufruf mit geschützter Ablage des Job- und Automationsschlüssels infrage. Ein Tarifwechsel oder neuer Dienst wurde nicht eingerichtet. [Vercel Cron](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) · [Supabase Cron](https://supabase.com/docs/guides/cron)

## Gezielte SMTP-Abnahme am 30.11.2026

[TEST-Auftrag RZ-00000005](https://handzettel-schulen-git-preview-ranzenmesse-hosted-marius7.vercel.app/admin/ranzen/auftraege?id=c4b46288-cce8-4df3-a06a-1e665b8719f8) wurde über die reguläre Abschlussmaske angelegt. Zubehör wurde als ausgegeben erfasst und das Set blieb abholbereit. Die Zahlung und die bewusste Abholbenachrichtigung erzeugten beide Mailereignisse über die regulären Verwaltungsaktionen. HTML und Text wurden geprüft. Nur das Set stand in der Abholmail.

Der vorhandene SMTP-Transport verwendete `Handzettel-Schulen.de <kontakt@bss-vogtland.de>` als Absender und `kontakt@bss-vogtland.de` als Antwortadresse und einzigen SMTP-Empfänger. Beide Ereignisse kamen aus dem geschützten gehosteten Mailjob.

| Ereignis-ID | Betreff | SMTP-Annahme, Berlin |
| --- | --- | --- |
| `8dc0746a-50d9-4b77-9049-cc7000db0e67` | [RANZENMESSE TEST] Deine Bestellbestätigung · RZ-00000005 | 30.11.2026, 16:20:51,698 |
| `be155526-b19b-46fc-a124-aea5ecd9295c` | [RANZENMESSE TEST] Deine Ranzenbestellung liegt bereit · RZ-00000005 | 30.11.2026, 16:20:51,581 |

Je Ereignis wurde genau ein SMTP-Versuch mit stabiler Message-ID gespeichert. Staging bewahrt die versendeten HTML- und Textfassungen, den Absender und die Zeitpunkte. Die anderen zwei Mailereignisse hatten null Versandversuche. Der Wiederholungsaufruf fand keine verfügbare Nachricht. Die Migration `20261130161557_ranzen_smtp_acceptance.sql` beschränkt die Übernahme auf explizit freigegebene Ereignis-IDs des benannten Auftrags und festen Empfängers. Die beiden temporären Freigaben wurden nach dem Test entfernt. Der Preview-Branch wird wieder mit `RANZEN_MAIL_MODE=preview` bereitgestellt.

Die Annahme durch den SMTP-Server ist belegt. Die Empfangsprüfung im Postfach, Kundenversand, Produktivübernahme, Katalogfreigabe und Prüfung auf vier physischen Tablets stehen aus. Die historischen Importentwürfe wurden im Staging während dieser Prüfung nicht bearbeitet.

## Zeitbegrenzte Cron-Abnahme am 30.11.2026

Im Staging-Projekt lief `ranzen-staging-mail-preview-smoke` (Job-ID `1`) im Minutenintervall. Supabase Cron rief `GET /api/cron/ranzen-mail` am stabilen Vercel-Preview-Link auf. Laufprotokoll und HTTP-Nachweis sind über Job-ID, Backend-PID und Zeitfenster verbunden. Die folgenden Aufrufe wurden von Cron ausgelöst.

| Lauf-ID | Start und HTTP-Ende, Europe/Berlin | HTTP und Worker | Vercel-Anfrage-ID |
| --- | --- | --- | --- |
| `1` | 18:12:00,063–18:12:01,330 MEZ | `200`, `{"mode":"preview","outcomes":[]}` | `lhr1::iad1::x457h-1796058720100-f5259637ac4a` |
| `2` | 18:13:00,014–18:13:01,045 MEZ | `200`, `{"mode":"preview","outcomes":[]}` | `lhr1::iad1::srnqk-1796058780040-f8b825bc980b` |

Beide Cron-Läufe endeten erfolgreich. Im Vorschaumodus gab es keine versandfähigen Ereignisse. Die Staging-Datenbank zählte vorher und nachher genau zwei SMTP-Versuche. Beide gehören zu RZ-00000005. HTML, Text, Message-IDs und Annahmestatus sind erhalten. In der getrennten manuellen Schutzprüfung antwortete Vercel ohne Automationszugang mit HTTP 302. Der Worker antwortete hinter dem Vercel-Schutz bei fehlendem und falschem Bearer-Schlüssel jeweils mit HTTP 401.

Der Testjob hat sich nach dem zweiten Aufruf deaktiviert. `cron.job.active` war anschließend `false` und es waren keine Läufe offen. Die zwei temporären Vault-Einträge wurden entfernt. Der gemeinsame Vercel-Automationsschlüssel und der Bearer-Schlüssel der Anwendung wurden weiterverwendet. Beide Schutzheader wurden ausschließlich für den verifizierten Preview-Endpunkt gesetzt.

### Wiederholung und Diagnose

1. Das Ziel als Supabase `handzettel-schulen-staging` (`wkyhbghuzhhsnpnyqmml`) zuordnen und `preview` am vorgesehenen Vercel-Link prüfen. `pg_cron` 1.6.4, `http` 1.6 und Vault 0.3.1 wurden für den Test verwendet.
2. [Staging-SQL](../scripts/ranzen-staging-cron.sql) als berechtigte Datenbankrolle anwenden. Die bestehenden Schlüssel geschützt unter `ranzen_staging_probe_vercel` und `ranzen_staging_probe_bearer` in Supabase Vault bereitstellen. Der erste Schlüssel kommt in `x-vercel-protection-bypass`, der zweite in `Authorization: Bearer …`. Das Skript enthält keine Schlüsselwerte.
3. Die kommentierte Aktivierung aus dem Skript ausführen. Ein bereits aktiver gleichnamiger Job bleibt bestehen. Das Testfenster schließt nach zwei Aufrufen beziehungsweise spätestens beim nächsten Lauf nach fünf Minuten. Zum vorzeitigen Stoppen den dort gezeigten `cron.alter_job`-Aufruf verwenden und laufende Aufrufe abwarten.
4. `cron.job_run_details` zeigt Status und Zeitfenster. `ranzen_staging_audit.mail_cron_requests` enthält HTTP-Status, bestätigte Worker-Antwort, SQL-Fehlerklasse oder Vercel-Anfrage-ID. Die beiden Tabellen lassen sich über Job-ID, PID und das Zeitfenster eines Laufs zuordnen. Vercel Runtime Logs können ergänzend anhand der Anfrage-ID geprüft werden.

Der synchrone HTTP-Aufruf speichert keine Anfrageheader in einer HTTP-Warteschlange. Das bei der Vorprüfung installierte `pg_net` wurde für den Test nicht verwendet. Die automatische Freigabe lehnte seine Entfernung wegen möglicher Auswirkungen auf andere Datenbanknutzer ab. Die Erweiterung blieb installiert.

### Versandreihenfolge und Produktivfreigabe

Die drei parallelen Worker konnten bisher eine Bestellbestätigung und die Abholmail für denselben Auftrag gleichzeitig übernehmen. Das erklärt, warum die Annahmezeiten von RZ-00000005 keine Reihenfolge der beiden Übergaben belegten. Die Staging-Migration `20261130180836_ranzen_mail_ordering.sql` prüft sowohl bei der Reservierung als auch unmittelbar vor dem Versandversuch, ob noch eine wartende, laufende, fehlgeschlagene oder unklare Bestellbestätigung im selben Auftrag und Mailmodus existiert. Nach eindeutiger Ablehnung kann die Bestellbestätigung kontrolliert wiederholt werden. Ein unklarer Status muss geklärt werden. Die Regel betrifft die Übergabe an den Versanddienst. Die Ankunft im Postfach hängt vom Zustellweg ab.

Der lokale Testadapter bestätigte mit den synthetischen Aufträgen RZ-00000034 bis RZ-00000036 die Übergabereihenfolge bei parallelen Worker-Aufrufen. Bei Ablehnung und unklarem Status blieb der Abholversuch zunächst bei null. Nach erfolgreicher Wiederholung beziehungsweise dokumentierter Annahme wurde die Abholmail im Adapter verarbeitet. Es wurde keine echte Mail ausgelöst.

Für den späteren Produktivbetrieb die produktiven Migrationen und die SMTP-Freigabe separat abnehmen, den geschützten Job bewusst auf der Produktionsbereitstellung terminieren sowie Fehler, Wiederholungen und unklare Annahmen überwachen. [Vercel Cron](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) · [Supabase Cron](https://supabase.com/docs/guides/cron) · [Synchroner PostgreSQL-HTTP-Aufruf](https://supabase.com/docs/guides/database/extensions/http)
