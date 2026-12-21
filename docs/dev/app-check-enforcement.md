# App Check Enforcement aktivieren (Betreiber-Anleitung)

Diese Anleitung beschreibt die manuellen Konsolen-Schritte, damit Firebase
Anfragen ohne gültiges App-Check-Token ablehnt. Sie enthält **keine**
Schlüsselwerte — alle Schlüssel bleiben in den GitHub Actions
Variables/Secrets bzw. in der lokalen `.env` (siehe `.env.example`).

## Hintergrund

- Die App initialisiert App Check in `src/services/firebase.ts`
  (`ReCaptchaV3Provider`), aber nur, wenn `VITE_RECAPTCHA_SITE_KEY` gesetzt
  ist. Der Site-Key ist eine öffentliche Kennung, kein Geheimnis; er wird
  in CI aus der Repository-Variable `VITE_RECAPTCHA_SITE_KEY` gelesen
  (`.github/workflows/ci.yml`).
- Ein vom Browser erzeugtes reCAPTCHA-Token schützt erst, wenn serverseitig
  geprüft wird. Bei Firebase App Check übernimmt das Firebase selbst —
  **aber nur, wenn die Durchsetzung (Enforcement) in der Firebase-Konsole
  aktiviert ist**. Enforcement ist keine Security Rule und steht nicht in
  `database.rules.json`.
- TravelHub hat kein eigenes Backend (statische GitHub-Pages-App, Browser
  schreibt direkt in die Realtime Database). Deshalb ruft niemand die
  reCAPTCHA-Enterprise-API („assessments“) direkt auf. Die Google-Mail
  „You aren't protected / unprotected events“ meldet genau das und ist
  **kein** Beleg dafür, ob App Check durchgesetzt ist: Sie zählt nur
  direkte `assessments`-Aufrufe, nicht die interne Prüfung durch Firebase.
  Entscheidend ist der Enforcement-Status in der Firebase-Konsole.
- Der Firebase-MCP-Server kann App Check weder lesen noch setzen (kein
  entsprechendes Tool) — Enforcement ist immer ein manueller
  Konsolen-Schritt.

## Voraussetzungen

1. In der Firebase-Konsole unter **Sicherheit → App Check** ist der
   Anbieter reCAPTCHA v3 für die Web-App registriert (Site-Key dort
   hinterlegen, falls noch nicht geschehen).
2. `VITE_RECAPTCHA_SITE_KEY` ist als Repository-Variable gesetzt und die
   Live-App wurde danach neu deployed (sonst enthält der Build keinen Key
   und es werden keine Tokens erzeugt).
3. Die Domains der Instanz sind beim reCAPTCHA-Schlüssel erlaubt (für
   Entwicklung zusätzlich `localhost`).

## Schritte

Reihenfolge einhalten, Produkt für Produkt:

1. **Firebase-Konsole → Sicherheit → App Check** öffnen
   (`https://console.firebase.google.com/project/<PROJECT_ID>/appcheck`).
2. Tab **APIs**: Messwerte für **Realtime Database** prüfen. Fast alle
   Anfragen sollten als „bestätigt“ (verified) erscheinen.
   - Hoher Anteil „veraltet“ (ohne Token): Es laufen noch alte Clients
     ohne App-Check-SDK — erst warten, bis sie aktualisiert sind, sonst
     werden legitime Nutzer ausgesperrt.
   - Hoher Anteil „unbekannt/ungültig“: mögliche Skript-Nutzung mit dem
     öffentlichen Web-API-Key — das ist genau der Fall, den Enforcement
     stoppt.
   - Gar keine Messwerte: Anbieter nicht registriert oder Build ohne
     Site-Key (siehe Voraussetzungen).
3. Messwert-Ansicht von **Realtime Database** aufklappen → **Enforce**
   wählen und bestätigen. Es kann bis zu ~15 Minuten dauern, bis die
   Durchsetzung wirkt. Ab dann werden nicht verifizierte Anfragen an die
   Datenbank abgelehnt.
4. **24–48 Stunden beobachten:** Live-App testen (Gruppe erstellen/
   beitreten, Anonym-Login), Browser-Konsole auf App-Check-Fehler prüfen,
   Nutzungs-Dashboard der Realtime Database ansehen.
5. Danach dasselbe für **Authentication**: Messwerte prüfen → Ansicht
   aufklappen → **Enforce**. Skripte ohne Browser-Token werden dann auch
   an der Auth-API abgewiesen.
6. Ergänzend (siehe `eigenes-firebase-projekt.md`, „Missbrauchsschutz“): Web-API-Schlüssel in
   der Google Cloud Console per HTTP-Referrer auf die Pages-Domain der
   Instanz beschränken und Nutzungs-Alarm für das Projekt aktivieren.

## Lokale Entwicklung nach aktiviertem Enforcement

- Für `localhost` ein Debug-Token registrieren: Firebase-Konsole →
  App Check → Debug-Tokens; im Browser einmalig
  `window.FIREBASE_APPCHECK_DEBUG_TOKEN = true` setzen und den ausgegebenen
  Token eintragen.
- Die Live-Instanz (deployed Domain) braucht kein Debug-Token.

## Was man nicht tun sollte

- **Kein eigenes `createAssessment`-Backend bauen** (Python-/Node-Samples
  oder REST-Aufruf), nur um die Google-Mail zu beruhigen. Ohne eigenes
  Backend, das Aktionen blockiert, würde ein Score-Wert nichts schützen;
  der Browser schreibt direkt in die Datenbank. Firebase Enforcement ist
  der dafür vorgesehene Hebel.
- **Niemals** API-Schlüssel, `RECAPTCHA_SECRET_KEY` o. Ä. als `VITE_`-
  Variable in den Frontend-Build geben — alles im Bundle ist öffentlich.
- Die beiden Google-Sample-Dateien (`captcha.py`, `node.js`) gehören nicht
  ins Repo; sie sind weder eingebaut noch deployed.

## Wenn etwas klemmt

- **Echte Nutzer werden abgewiesen:** Enforcement vorübergehend in
  derselben Ansicht deaktivieren, Verified-Anteil in den Messwerten
  prüfen, neu deployen und erst dann erneut enforcen.
- **Keine Messwerte sichtbar:** Prüfen, ob der Anbieter in der Konsole
  registriert ist und ob der aktuelle Build den Site-Key enthält
  (CI-Variable gesetzt + Deploy danach).
- **Nur localhost betroffen:** Debug-Token fehlt (siehe oben).
