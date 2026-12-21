# Eigenes Firebase-Projekt (Betreiber-Anleitung)

Diese Anleitung richtet sich an Betreiber, die TravelHub mit einer eigenen
Firebase-Instanz hosten wollen. Sie steht bewusst nicht in der README —
Nutzerinnen und Nutzer der öffentlichen Instanz brauchen sie nicht.

## Firebase-Projekt einrichten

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

### Gruppenkasse: Schreibregeln

Für die Gruppenkasse sind neue Schreibregeln nötig — `database.rules.json`
enthält die Namespaces `expenses/`, `settlements/` und
`bookingLog/`. In der laufenden Instanz sind sie seit dem
13.12.2026 deployed und per REST-Probes verifiziert (gültige
Buchungen möglich; Float-Beträge, negative Anteile, unbekannte
Felder, Selbst-Ausgleich und nachträgliche Log-Änderungen werden
abgelehnt). Wer die App selbst hostet, muss die Regeln wie gewohnt
deployen — sonst lehnt die Datenbank Buchungen ab (die App zeigt
dann einen Fehler und behält die Eingaben, statt „gespeichert“
zu melden).

## Missbrauchsschutz (optional, empfohlen)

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
   ausgegebenen Token eintragen). Details: `app-check-enforcement.md`
   in diesem Ordner.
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
   um die Standardwerte aus `.env.example` zu überschreiben (leer heißt:
   die Standardwerte aus `.env.example` werden verwendet).
