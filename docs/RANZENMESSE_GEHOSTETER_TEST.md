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

Die GitHub-CLI-Anmeldung meldete einen ungültigen gespeicherten Token. Die Vercel-CLI 54.20.0 war für das vorhandene Projekt angemeldet. Supabase CLI 3.4.0 konnte Schlüsseltypen des explizit angegebenen Staging-Projekts prüfen. Keine Schlüsselwerte werden protokolliert.

## Mailjob und Folgeschritte

`GET /api/cron/ranzen-mail` ist mit dem separaten Bearer-Schlüssel geschützt. Der Vorschaumodus speichert und zeigt Ereignisse ohne Versandversuch. Ein manueller Aufruf beweist nur Erreichbarkeit und Autorisierung, keine aktive Zeitplanung.

Vercel Cron läuft auf Produktionsbereitstellungen. Der Hobby-Tarif bietet tägliche Intervalle, Pro und Enterprise erlauben Intervalle bis zu einer Minute. Für eine spätere Staging-Prüfung kommt der Cron-Dienst des vorhandenen Supabase-Projekts mit einem HTTP-Aufruf und geschützter Ablage der Schlüssel infrage. Bei Vercel Deployment Protection braucht auch der Scheduler zulässigen Zugang zur Vorschau. Ein Tarifwechsel oder neuer Dienst ist dafür in diesem Durchlauf nicht eingerichtet. [Vercel Cron](https://vercel.com/docs/cron-jobs/usage-and-pricing) · [Supabase Cron](https://supabase.com/docs/guides/cron)

Echter SMTP-Versand, Produktivübernahme, Katalogfreigabe und Prüfung auf vier physischen Tablets benötigen jeweils eine eigene Abnahme. Die historischen Importentwürfe dürfen in der Testdatenbank weder veröffentlicht noch mit Verkaufsfreigaben versehen werden.
