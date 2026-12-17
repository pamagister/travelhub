# Plan: Firebase Hardening — Abuse-Schutz, Traffic, Multi-Device-Zugang

Status: approved 2026-12-17 (Grilling Q1–Q17, alle Empfehlungen bestätigt)
Ausführung: workflow-autopilot, eine Session pro Work Package (WP), wo sinnvoll
als frische Subagent-Session. Diese Datei ist die einzige Quelle der Wahrheit
für Scope, Entscheidungen, Akzeptanzkriterien und Fortschritt.

## Settled Decisions (verbindlich)

- **Q1 Identität:** Anonymer Default bleibt. Optional echte E-Mail + Passwort
  zum Absichern (`linkWithCredential`, UID bleibt gleich). Kein erfundener
  Nutzername/Fake-E-Mail — Firebase Auth kann das nicht nativ, und ohne
  echtes Postfach gibt es keinen Passwort-Reset. E-Mail steht nur bei
  Firebase Auth, nie in der RTDB, wird Mitreisenden nie gezeigt.
- **Q2 Bedrohung (v1):** Nur Szenario (1) externer Angreifer ohne Link
  (massenhaft anonyme Accounts/Gruppen, Quota verbrennen). Schutz gegen
  böswillige Mitglieder und Link-Flutung ist **nicht** v1 (nur Q13 hilft dort
  mit). Keine In-Gruppen-Mengen-Caps, keine Cloud Functions in v1.
- **Q3 App Check:** reCAPTCHA v3 (Code in `src/services/firebase.ts`
  vorhanden, inert ohne Site-Key) in der Firebase-Konsole für RTDB **und**
  Auth enforcen. Kein Bilderrätsel. Das ist der einzige wirksame Hebel gegen
  (1), weil pro Angriff kostenlos neue anonyme UIDs entstehen — „Rate Limit
  pro Geräte-ID“ allein greift nicht.
- **Q4 Traffic:** Kein 10s-Polling. `onValue`-Push bleibt. Stattdessen
  Schreib-Bündelung: fixes 10s-Fenster (Q7), nur Stepper/Toggle-Pfade
  verzögerbar (Q8), Flush bei `pagehide`/`hidden` (Q9).
- **Q5 Durchsetzung:** RTDB-Rules only, keine Cloud Functions in v1.
- **Q6/Q13 Lesen:** Strikte Member-Only-Read-Regel (`uidMembers/{uid}` →
  Mitglied existiert), keine Vorab-Ausnahme. Join-Handshake schreibt erst
  (`uidMembers` + Mitglied), liest dann. Ersteller:in ist ab der atomaren
  Erstellung Mitglied, braucht keine Ausnahme.
- **Q10 Reset:** `sendPasswordResetEmail`, Button in Restore-Card (Home) und
  im „Dein Zugang“-Panel, immer neutrale Antwort (kein
  Existiert/Nicht-existiert-Leak).
- **Q11 Multi-Device:** Kein geräteübergreifender Sync der lokalen
  Gruppenliste. Ablauf auf Gerät 2: gleiches Login → Einladungslink erneut
  öffnen → Mitgliedschaft wird über `uidMembers` wiedergefunden. Wird so im
  Text dokumentiert (Q15).
- **Q12 Rollout:** Site-Key deployen, testen, Enforcement RTDB zuerst
  (24–48 h beobachten), dann Auth. **Rules deployt der Agent selbst per
  Firebase-MCP** (`firebase_validate_security_rules` type `rtdb`, dann
  `firebase_deploy` only `database`, danach `firebase_get_security_rules`
  zur Kontrolle). App-Check-Enforcement und sonstige Konsolen-Schritte kann
  der MCP nicht — sie stehen in „Manuelle Schritte“ unten.
- **Q14 Konto wechseln:** Kein Sign-out, kein Konto-Wechsel — auch nicht in
  v2. Restore ersetzt auf dem Gerät den bisherigen anonymen Zugang; ehrlicher
  Hinweistext statt Wechsel-Feature.
- **Q16 Alarm:** Keine Euro-/Zahlen-Schwelle im Plan (Spark). Stattdessen
  manuelle Checkliste unten (Quota-Warnungen an Owner-Mail, Usage-Dashboard
  im Rollout-Fenster wöchentlich prüfen).
- **Secrets (Betreiber, 2026-12-17 gemeldet):** GitHub-Secrets
  `VITE_RECAPTCHA_SITE_KEY` und `RECAPTCHA_SECRET_KEY` sind hinterlegt.
  Werte niemals committen oder im Plan speichern. Achtung: `ci.yml` liest
  `vars.VITE_RECAPTCHA_SITE_KEY` — ein nur als Secret vorliegender Key baut
  leer; WP5 ergänzt einen `vars || secrets`-Fallback im Build-Schritt.
  Nachtrag 2026-12-17: Betreiber meldet, die Variable existiert nun auch.
  `RECAPTCHA_SECRET_KEY` wird clientseitig nie verwendet (kein Server-Verify
  ohne Cloud Functions) und darf **nicht** als `VITE_`-Variable in den
  Bundle gelangen.

## Nicht in v1 (explizit vertagt)

- Mengen-Caps gegen Mitglieder/Link-Inhaber (Einträge pro Gruppe, Gruppen pro
  UID/Tag, Captcha-Rätsel).
- Geräteübergreifender Sync der Gruppenliste (`users/{uid}/groupIds`-Index).
- Cloud Functions / serverseitige Quotas pro UID.
- Sign-out / Konto-Wechsel (endgültig, nicht v2).
- Echter Nutzername ohne E-Mail.

## Work Packages

### WP1 — Rules: Member-Only-Read + Handshake-Reihenfolge

- [x] `database.rules.json`: Read auf `groups/$groupId` (und Kaskade)
  member-only; Gruppen-Erstellung/-Löschen und alle bestehenden
  Write-/Validate-Regeln unverändert. Keine anderen Rule-Änderungen.
- [x] Join-Handshake (`GroupScreen.tsx` Identitäts-Block): Reihenfolge
  Schreiben vor Lesen für Neu-Beitretende sicherstellen; Ersteller-Flow
  (atomare Erstellung inkl. `uidMembers`/`admins`) unberührt.
- [x] Tests: Rules-Verhalten ist im Repo nicht testbar (kein Emulator) —
  bestehende Testsuite muss grün bleiben; Join- und Erstellungs-Flow per
  Code-Review gegen Handshake-Reihenfolge abgesichert.
- [x] Deploy-Reihenfolge: Code (Handshake/Client) zuerst per CI auf Pages,
  **dann** Rules per MCP deployen (`firebase_validate_security_rules`
  `rtdb` → `firebase_deploy` only `database` →
  `firebase_get_security_rules` zur Verifikation). Rules nie vor dem
  passenden Client deployen.
- Akzeptanz: Nicht-Mitglied mit Link allein kann nichts lesen; Beitritt per
  Link und Gruppenerstellung funktionieren unverändert.

### WP2 — Passwort-Reset

- [x] `sendPasswordResetEmail` in `src/services/auth.ts` als
  `requestPasswordReset(email)` verdrahten.
- [x] Button „Passwort vergessen?“ in beiden Flows: Home-Restore-Card
  (`HomeScreen.tsx`) und „Dein Zugang“-Panel (`AccountSecurityPanel.tsx`),
  jeweils mit der eingetippten E-Mail.
- [x] Immer neutrale Erfolgsmeldung, kein Enumeration-Leak; Fehlertexte
 sinngemäß wie bestehende Restore-Fehler.
- Akzeptanz: Reset-Mail kommt bei echtem Konto an; UI verrät nie, ob die
  E-Mail existiert; bestehende Anmelde-/Sichern-Flows unverändert.

### WP3 — 10s-Schreib-Bündelung (fixes Fenster, nur Hochfrequenz-Pfade)

- [x] Im LocalFirst-Outbox (`src/data/localFirst.ts`): verzögerbare Ops
  (Selections, Shopping-Toggles/Overrides — die Stepper/Toggle-getriebenen
  Pfade) werden pro Pfad coalesced (letzter Wert gewinnt) und in festem
  Fenster spätestens alle 10 s geflusht; kein Timer-Reset durch neue Ops.
- [x] Sofort (kein Fenster): Gruppe erstellen/löschen, Ausgaben/Settlements
  (+ `bookingLog`), Mitglieder/Admins, manuelle Items beim Speichern, alle
  Multi-Location-Updates (Geld/Mitglieder-Löschung).
- [x] Flush-Bypass bei `pagehide` und `visibilitychange` → `hidden` sowie
  Routenwechsel; persistierte Outbox (IndexedDB) bleibt Fallback.
- [x] Keine Änderung an Listener-Topologie (`onValue` bleibt); keine
  Polling-Architektur.
- Akzeptanz: Dauer-Tippen in Steppern erzeugt ≤ 1 Write pro Pfad pro 10 s;
  Geld-/Struktur-Ops schreiben sofort; Tab-Schließen verliert nichts;
  bestehende Suite grün (Outbox-Tests ggf. ergänzen/anpassen).

### WP4 — Texte: „Dein Zugang“ + Home-Restore (Inhalt aus Q15)

- [x] `AccountSecurityPanel.tsx`: anonyme und abgesicherte Zustände nach Q15
  (optional absichern, kein Nutzername ohne E-Mail, Verlust ohne Absicherung
  + Admin-UID-Rettungsweg, Reset-Hinweis, Datenschutz-Satz bleibt).
- [x] Abgesicherter Zustand: Multi-Device-Ablauf in eigenen Worten
  (anderes Gerät anmelden → Link erneut öffnen → Mitgliedschaft gefunden;
  Gruppenliste wird nicht übertragen; Restore ersetzt anonymen Zugang
  dieses Geräts).
- [x] `HomeScreen.tsx` Restore-Card: Kurzform desselben Ablaufs + Reset-Button
  (zusammen mit WP2).
- Akzeptanz: Kein Text verspricht Nutzername, Gruppenlisten-Sync oder
  Konto-Wechsel; alle Q15-Punkte in beiden Zuständen abgedeckt.

### WP5 — App Check aktivieren + Betreiber-Runbook

- [x] CI (`.github/workflows/ci.yml`, Build-Job): `VITE_RECAPTCHA_SITE_KEY`
  aus `vars` mit Fallback auf `secrets` lesen, damit der hinterlegte Secret
  auch als Variable wirkt; `RECAPTCHA_SECRET_KEY` **nicht** in den Build
  geben (Bundle-Leak). PR-Builds bekommen ihn nicht erzwungen (Forks).
- [x] Prüfen: `initializeAppCheckOnce()` mit gesetztem Key läuft fehlerfrei
  (kein Throw, Token auto-refresh an); ohne Key bleibt App Check aus.
- [x] Abschnitt „Manuelle Schritte (Betreiber)“ in dieser Datei (s. u.)
  vollständig und nummeriert; Rollout-Reihenfolge RTDB → Auth mit
  Beobachtungsfenster dokumentiert.
- Akzeptanz: Gebaute App enthält Site-Key (bzw. CI-Build grün mit gesetzter
  Variable); Betreiber kann alle manuellen Schritte ohne Rückfragen
  ausführen; kein Secret im Code/Repo.

## Manuelle Schritte (Betreiber, nicht per MCP möglich)

Reihenfolge einhalten. Rules-Deploy ist **kein** manueller Schritt (WP1 per
Firebase-MCP durch den Agenten, nach grüner CI des Clients).

1. Firebase-Konsole → App Check: reCAPTCHA-v3-Anbieter aktivieren, Site-Key
   für die Web-App erzeugen. (Key liegt als GitHub-Secret
   `VITE_RECAPTCHA_SITE_KEY` vor; falls er dort fehlt, hier erzeugen und als
   **Variable** `VITE_RECAPTCHA_SITE_KEY` in GitHub Settings → Secrets and
   variables → Actions → Variables hinterlegen — WP5-Fallback liest sonst
   den Secret.)
2. Nach Deploy mit gesetztem Key im eigenen Browser testen: App lädt,
   Anmeldung/Anonym-Login funktioniert, Konsole ohne App-Check-Fehler.
3. Konsole → App Check → Enforcement für **Realtime Database** aktivieren.
   24–48 h Nutzung beobachten (Usage-Dashboard, keine Auth-Fehler von
   echten Geräten).
4. Danach Enforcement für **Authentication** aktivieren. Skripte ohne
   Browser-Token werden dann an beiden Diensten abgewiesen.
5. Konsole/auth prüfen: Anbieter „Anonym“ und „E-Mail/Passwort“ aktiviert.
6. API-Key einschränken: Google Cloud Console → APIs & Dienste →
   Zugangsdaten → HTTP-Referrer-Beschränkung auf die Pages-Domain.
7. Projekt-/Nutzungs-Warnungen an die Owner-Mail aktivieren; im
   Rollout-Fenster Dashboard wöchentlich prüfen (keine Zahlen-Schwelle,
   Q16). `RECAPTCHA_SECRET_KEY` bleibt ungenutzt liegen (kein Server-Verify
   in v1) — nicht löschen müssen, aber nicht ins Frontend geben.

## Progress / Handoff

- Completed: Grilling Q1–Q17 (2026-12-17), Plan erstellt. Issues: WP1 #50,
  WP2 #47, WP3 #48, WP4 #49, WP5 #8 (vorbestehend, wiederverwendet).
- Active: WP1 komplett (Commit c42313b, CI 49937916090 grün, Rules per MCP
  deployed, Job 1797466038971 success; `firebase_get_security_rules` wirft
  intern „Invalid URL“, Live-Readback daher nicht möglich). WP2 umgesetzt
  (Reset in beiden Flows, neutrale Texte, neue Tests). WP3 umgesetzt:
  fixes 10s-Fenster, Coalescing nur für Leaf-`set`/`remove` unter
  selections/shoppingState/shoppingOverrides; alle `update()`-Ops
  (inkl. `setOverride`-Patch) bleiben sofort — Reviewer-Entscheidung.
  `flushOutbox()` bypasst das Fenster weiterhin (Reconnect/Konstruktion).
  WP4 umgesetzt (Copy in beiden Zuständen + Home-Restore-Kurzform).
  WP5 Code/Runbook fertig (CI-Fallback vars||secrets; Variable existiert
  laut Betreiber, App Check initialisiert in Prod-Builds bereits).
- Next: Betreiber-Schritte 1–7 unten (v. a. Enforcement RTDB → Auth).
  Issue #8 bleibt dafür offen (vorbestehend, wird nicht geschlossen).
- Relevant files: `database.rules.json`, `src/services/auth.ts`,
  `src/services/firebase.ts`, `src/data/localFirst.ts`,
  `src/features/group/GroupScreen.tsx` (Handshake),
  `src/features/group/AccountSecurityPanel.tsx`,
  `src/features/home/HomeScreen.tsx`, `.github/workflows/ci.yml`.
- Decisions: siehe Settled Decisions oben. Q14 verschärft: kein Sign-out,
  auch nicht in v2.
- Blockers: App-Check-Enforcement erst nach Betreiber-Schritten 1–4.
- Last verification: — (Plan-Phase)
- Context status: fresh — Ausführung je WP in eigener Session.
