# travelhub

Gemeinsame Reiseplanung für Crews und Reisegruppen: Essen planen,
Einkaufsliste automatisch erzeugen und zusammen einkaufen — pseudonym,
direkt im Browser und als installierbare Web-App (PWA).

TravelHub führt das bewährte Excel-Planungstool für größere Reisegruppen
in eine Web-App über: Statt Rezepte und Mengen in Tabellen zu pflegen,
wählst du für eure Reise einfach aus, wie oft jedes Gericht auf den Tisch
kommt — die Einkaufsliste entsteht daraus von selbst.

## So funktioniert's

1. **Gruppe erstellen & Link teilen** — keine E-Mail-Adresse und kein
   Passwort nötig. TravelHub legt im Hintergrund eine anonyme Firebase-
   Identität an. Wer den Einladungslink hat, kann der Gruppe beitreten.
2. **Reise einstellen** — Personen, Reisetage und Anzahl
   „Antialkoholiker“ genügen als Planungsgrößen.
3. **Essen auswählen** — Frühstück, Snacks und Abendessen werden gezählt
   („4× Frühstück 1, 3× Frühstück 2“), dazu Drink-Runden und die
   Getränke-Grundversorgung pro Person und Tag.
4. **Einkaufsliste abhaken** — Zutaten aller Rezepte werden gebündelt,
   auf verkäufliche Gebinde gerundet (z. B. „64× Flasche 1,5 l“) und nach
   Rubriken sortiert. Beim Einkaufen hakt jeder ab, was im Wagen liegt —
  wer was besorgt hat, sieht die ganze Gruppe.
5. **Als Text teilen** — die fertige Liste lässt sich kompakt kopieren
   und z. B. an die Vorcrew schicken.

Zusätzliche Wünsche außerhalb der Rezepte (Spezialwünsche der Gruppe)
lassen sich manuell ergänzen. Bereits mitgebrachte Mengen („Vorcrew“)
werden vor der Gebinde-Berechnung abgezogen.

## Funktionen (Version 1)

- Reiseplanung mit Personen, Tagen und Antialkoholikern
- Rezeptauswahl für Frühstück (inkl. Add-ons), Snacks, Abendessen
  und Drinks — aus dem Katalog des Excel-Tools (34 Rezepte plus
  Lebensmittel-Datenbank mit Nährwerten)
- Getränke-Grundversorgung: Wasser und Alkoholika pro Person/Tag,
  allgemeine Getränke und Knabbereien als Gesamtmengen
- Automatisch generierte, gebindegerundete Einkaufsliste in 11 Rubriken
- Gemeinsames Abhaken in Echtzeit mit Namensanzeige, Filter offen/erledigt
- Pseudonyme Mitglieder mit optional abgesichertem Zugang, Admin-Verwaltung und Gastpersonen ohne eigenes Konto
- Gemeinsame Mitbringliste mit Teilmengen-Zusagen, Fortschrittsanzeige und Wiederherstellung ausgeblendeter Einträge
- Umfrage: persönliche Ernährungs- und Getränkeangaben sowie Veto-/Neutral-/Super-Abstimmungen für Zwischenmahlzeiten und Abendessen, mit anonymer, standardmäßig eingeklappter Statistik (Counts und Getränke-Gewichte)
- Gruppenkasse: Ausgaben in Euro buchen (Betrag, Kategorie, Tag, wer
  bezahlt hat), gleichmäßig auf die angehakten Personen aufteilen
  (z. B. Kinder beim Alkohol oder Spätankömmlinge abwählen),
  Salden mit vereinfachten oder paarweisen Überweisungsvorschlägen,
  Ausgleichszahlungen verbuchen, Auswertung nach Kategorie, Tag und
  Person sowie ein für alle sichtbares Buchungslog (wer hat wann
  welche Buchung eingetragen, bearbeitet oder gelöscht)
- Plausibilitäts-Checks (z. B. Frühstücke für alle Tage? Genug Wasser?)
  sowie Preis-, Gewichts- und Energie-Schätzung (kJ pro Person und Tag)
- Teilen per Link und als Text, JSON-Export/-Import der Gruppendaten
- Installierbar als PWA; die App-Schale funktioniert offline

### Gruppenkasse im Detail

Alle Beträge werden in Cent gespeichert; die Anteile einer Buchung
ergeben immer exakt den Gesamtbetrag (Restcents gehen an die ersten
Personen in der Liste). Als bezahlt markierte Überweisungen werden
als eigene Ausgleichszahlungen gespeichert und verrechnen die
Salden entsprechend — Vorschläge werden daraus immer neu berechnet.
Jede Buchung zeigt im Log, wer sie eingetragen hat und wann; das
Buchungslog bleibt auch nach dem Löschen einer Buchung sichtbar.
Beim Import werden nur Buchungen übernommen, deren Anteile exakt
die Summe ergeben; fehlerhafte Datensätze werden verworfen statt
die Salden zu verfälschen. **Wichtig für Betreiber:** Für die
Gruppenkasse sind neue Schreibregeln nötig — `database.rules.json`
enthält die Namespaces `expenses/`, `settlements/` und
`bookingLog/`. In der laufenden Instanz sind sie seit dem
13.12.2026 deployed und per REST-Probes verifiziert (gültige
Buchungen möglich; Float-Beträge, negative Anteile, unbekannte
Felder, Selbst-Ausgleich und nachträgliche Log-Änderungen werden
abgelehnt). Wer die App selbst hostet, muss die Regeln wie gewohnt
deployen — sonst lehnt die Datenbank Buchungen ab (die App zeigt
dann einen Fehler und behält die Eingaben, statt „gespeichert“
zu melden).

## Roadmap

- Tagesbezogener Essensplan (statt reiner Zählung)
- Rezepte und Lebensmittel selbst pflegen/erweitern
- Belegfotos an Buchungen der Gruppenkasse (derzeit bewusst ohne Foto-
  Upload; das Datenmodell sieht die Erweiterung vor)
- Aufteilung der Gruppenkasse nach Anteilen/Prozent (derzeit gleichmäßig
  auf die ausgewählten Personen)
- PDF- und Excel-Export

## Technik

- Frontend: React, TypeScript, Vite (PWA)
- Synchronisation: Firebase Realtime Database — jede Gruppe ist ein
  eigener, per Zufalls-ID geschützter Bereich unter einem Einladungslink;
  pseudonyme Firebase-Authentifizierung, optional mit E-Mail/Passwort absicherbar
- Hosting: GitHub Pages über GitHub Actions; keine bezahlte Infrastruktur nötig
- Der Lebensmittel- und Rezeptkatalog stammt aus dem Excel-Tool und wird
  als versionierter Datenbestand mit der App ausgeliefert

Die Benutzeroberfläche und diese Dokumentation sind deutsch; Code und
Planungsdokumente sind englisch.

## Entwicklung

Voraussetzung: Node.js 22 und npm. Nach dem Auschecken:

```bash
npm ci            # Abhängigkeiten installieren
cp .env.example .env   # Firebase-Werte bei Bedarf anpassen (vorbelegt)
npm run dev       # Entwicklungsserver
npm test          # Tests ausführen
npm run build     # Produktionsbau nach dist/
```

Ohne `.env` oder mit leeren Werten in `.env` verwendet die App die
öffentlichen Standardwerte aus `.env.example` (die GitHub-Pages-Instanz
des Maintainers). Für ein eigenes Firebase-Projekt siehe den Abschnitt
„Eigenes Firebase-Projekt“ weiter unten.

## Eigenes Firebase-Projekt

TravelHub synchronisiert über eine Firebase Realtime Database. Für eine
eigene Instanz:

1. In der [Firebase-Konsole](https://console.firebase.google.com) ein
   Projekt anlegen und darin eine **Realtime Database** erstellen
   (Standort `europe-west1`).
2. Eine **Web-App** im Projekt registrieren und die Config-Werte
   (API-Schlüssel, Auth-Domain, Datenbank-URL, Projekt-ID,
   Storage-Bucket, Messaging-Sender-ID, App-ID) übernehmen. Die
   Datenbank-URL muss auf die tatsächliche Instanz zeigen
   (z. B. `https://<projekt>-default-rtdb.europe-west1.firebasedatabase.app`)
   — sonst verbindet sich die App mit der falschen Region und
   Schreibvorgänge hängen.
3. Die Werte in `.env` als `VITE_FIREBASE_*` eintragen (siehe
   `.env.example` als Vorlage).
4. Die Sicherheitsregeln deployen: Die Datei `database.rules.json` aus
   diesem Repository enthält die Regeln (Wurzel gesperrt, Zugriff nur
   unter `groups/{Gruppen-ID}`, Schema-Prüfungen). Entweder per
   Firebase CLI (`npx firebase-tools login`, dann
   `npx firebase-tools deploy --only database`) oder den Inhalt der
   Datei in der Firebase-Konsole unter Datenbank → Regeln einfügen und
   veröffentlichen.

**Wichtig:** Bitte niemals offene Regeln (`".read": true, ".write": true`)
verwenden — sonst kann jeder die gesamte Datenbank lesen und schreiben.
TravelHub verwendet Firebase Authentication: Anonymous ist der Standard,
E-Mail/Passwort ist ausschließlich als freiwillige Absicherung und zur
Wiederherstellung vorgesehen. In der Firebase-Konsole müssen unter
**Authentication → Sign-in method** die Anbieter **Anonymous** und
**Email/Password** aktiviert werden. Die E-Mail-Adresse wird nicht in
Gruppendaten gespeichert oder anderen Mitgliedern angezeigt. Firebase
Analytics wird nicht aktiviert. Gruppenmitgliedschaften verwenden eine
stabile, pseudonyme Member-ID; die Firebase-UID wird getrennt davon in
`uidMembers/` zugeordnet. Dadurch bleibt die Mitgliedschaft bei einer
verknüpften Anmeldung erhalten. Gruppenadmins können weitere Admins
ernennen, Gastpersonen ohne eigenen Zugang anlegen und einen neuen
Firebase-Zugang einer bestehenden Member-ID zuordnen. Für die manuelle
Wiederherstellung teilt der betroffene Nutzer seine Firebase-UID mit einem
Admin. Diese UID ist keine E-Mail-Adresse und kein Passwort, sollte aber
nur direkt an einen vertrauenswürdigen Gruppenadmin weitergegeben werden.

**Wichtig für den Betreiber:** Den Tarif auf **Spark** belassen. Keine
Identity-Platform-Erweiterung und keine automatische Bereinigung anonymer
Konten aktivieren. Die optionale Verknüpfung eines anonymen Kontos mit
E-Mail/Passwort läuft direkt über das Firebase-Client-SDK und benötigt
keine Cloud Functions. Nach dem Aktivieren der Anbieter müssen die jeweils aktuellen
Realtime-Database-Regeln aus `database.rules.json` veröffentlicht werden;
bis dahin greifen die neuen Schutzregeln der Live-Datenbank noch nicht.
Die aktuelle Regelversion erwartet `uidMembers/`-Zuordnungen und Admin-Rollen
unter stabilen Member-IDs. Bereits mit einer älteren TravelHub-Version
erstellte Testgruppen besitzen diese Struktur nicht und sollten neu erstellt
werden; eine automatische Migration ist nicht vorgesehen.

### Missbrauchsschutz (optional, empfohlen)

Der Firebase-Web-API-Schlüssel ist öffentlich (kein Geheimnis) — die
Sicherheitsregeln schützen die Daten. Damit Dritte den Schlüssel nicht aus
fremden Skripten nutzen (eigene Gruppen anlegen, Kontingent verbrauchen),
kann der Betreiber einmalig in den Konsolen nachziehen:

1. **App Check für die Realtime Database:** Ein reCAPTCHA-v3-Schlüsselpaar
   in der Google Cloud Console erstellen (Domains: die Pages-Domain der
   Instanz, für Entwicklung zusätzlich `localhost`). Den Site-Schlüssel
   (öffentlich) als `VITE_RECAPTCHA_SITE_KEY` in `.env` bzw. als
   Repository-Variable setzen und neu deployen. Erst danach in der
   Firebase-Konsole unter **App Check → Realtime Database** die
   Durchsetzung (Enforcement) aktivieren. Ohne gesetzten Schlüssel bleibt
   App Check aus und die App verhält sich unverändert. Für die lokale
   Entwicklung nach aktivierter Durchsetzung ein Debug-Token registrieren
   (Firebase-Konsole: App Check → Debug-Tokens; im Browser einmalig
   `window.FIREBASE_APPCHECK_DEBUG_TOKEN = true` setzen und den
   ausgegebenen Token eintragen).
2. **API-Schlüssel einschränken:** Google Cloud Console → APIs &
   Dienste → Anmeldedaten → Web-API-Schlüssel: HTTP-Referrer-Beschränkung
   auf die eigene Domain (z. B. `pamagister.github.io/*`, für Entwicklung
   `localhost/*`) und die API-Beschränkung auf die benötigten
   Firebase-APIs setzen. Änderungen wirken nach wenigen Minuten — danach
   die Live-Instanz kurz prüfen.
3. **Nutzungsalarm:** Für die Realtime Database ein Budget bzw. eine
   Nutzungsbenachrichtigung setzen, falls je vom kostenlosen Plan
   gewechselt wird.

## Veröffentlichen (GitHub Pages)

Die öffentliche Instanz läuft unter
`https://pamagister.github.io/travelhub` (keine eigene Domain, kein
zusätzliches Webhosting). Veröffentlicht wird automatisch per
GitHub Actions (`.github/workflows/deploy-pages.yml`):

1. Im Repository unter **Settings → Pages** als Quelle
   „GitHub Actions“ auswählen (einmalig).
2. Das Deploy läuft bei jedem Push auf `main` (oder manuell über
   „Run workflow“): Tests, Build, Upload nach GitHub Pages.
3. Optional: Repository-Variablen `VITE_FIREBASE_*` unter
   **Settings → Secrets and variables → Actions → Variables** setzen,
   um die oben genannten Standardwerte zu überschreiben (leer heißt:
   die Standardwerte aus `.env.example` werden verwendet).

## Export, Import und Installation

- **Export/Import:** Auf dem Gruppenbildschirm kannst du die Gruppe als
  JSON-Datei exportieren (Button „Gruppe exportieren (JSON)“). Auf der
  Startseite importiert dieselbe Art Datei eine Kopie als neue Gruppe
  mit neuer ID — nützlich als Sicherung oder zum Übertragen.
- **Offline:** TravelHub ist online-first synchronisiert: Änderungen
  gehen in Echtzeit an alle Gruppenmitglieder; ohne Netzverbindung
  werden sie gespeichert und beim nächsten Verbinden synchronisiert
  (die App-Schale selbst funktioniert nach dem ersten Laden offline).
- **Installation:** Im Browser lässt sich TravelHub als App installieren
  (PWA) — je nach Browser über das Installationssymbol in der
  Adressleiste oder den Menüpunkt „App installieren“.

## Sicherheitshinweis

Der Einladungslink ist wie ein Passwort zu behandeln: Wer ihn besitzt,
kann die Gruppe lesen und bearbeiten. Teile ihn nur mit Mitreisenden.

## Rechtliches

- [Datenschutzerklärung](docs/legal/datenschutz.md)
- [Nutzungsbedingungen](docs/legal/nutzung.md)
- [Impressum](docs/legal/impressum.md) (Anschrift noch zu ergänzen)

## Lizenz

MIT — siehe [LICENSE](LICENSE).
