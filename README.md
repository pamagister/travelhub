# TravelHub

**Gemeinsam wird's einfacher.** Gemeinsame Reiseplanung für Crews und
Reisegruppen: Essen planen, Einkaufsliste automatisch erzeugen und
zusammen einkaufen — pseudonym, direkt im Browser und als installierbare
Web-App (PWA).

TravelHub führt das bewährte Excel-Planungstool für größere Reisegruppen
in eine Web-App über: Statt Rezepte und Mengen in Tabellen zu pflegen,
wählst du für eure Reise einfach aus, wie oft jedes Gericht auf den Tisch
kommt — die Einkaufsliste entsteht daraus von selbst.

👉 **Jetzt ausprobieren: [pamagister.github.io/travelhub](https://pamagister.github.io/travelhub/)**
— Gruppe erstellen, Link teilen, losplanen. Keine E-Mail-Adresse und kein
Passwort nötig.

## So funktioniert's

1. **Gruppe erstellen & Link teilen** — TravelHub legt im Hintergrund eine
   anonyme Firebase-Identität an. Wer den Einladungslink hat, kann der
   Gruppe beitreten.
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
lassen sich manuell ergänzen. Bereits vorhandene Mengen („Vorcrew“ bzw.
Übergabe-Bestand) werden vor der Gebinde-Berechnung abgezogen.

## Funktionen

Von der Reisevorbereitung bis zur Übergabe an die nächste Crew begleitet
die App die Gruppe in fünf Bereichen — Abstimmung, Menüplanung,
Einkaufsliste, Übergabe und Gruppenkasse — plus Rezepten und Einstellungen.

### Abstimmung

- Persönliche Ernährungs- und Getränkeangaben sowie
  Veto-/Neutral-/Super-Abstimmungen für Zwischenmahlzeiten und Abendessen,
  mit anonymer, standardmäßig eingeklappter Statistik (Counts und
  Getränke-Gewichte)
- **Mitbringen:** gemeinsame Liste mit Teilmengen-Zusagen,
  Fortschrittsanzeige und Wiederherstellung ausgeblendeter Einträge

### Menüplanung

- Reiseplanung mit Personen, Tagen und Antialkoholikern
- Rezeptauswahl für Frühstück (inkl. Add-ons), Snacks, Abendessen und
  Drinks — aus dem Katalog des Excel-Tools (34 Rezepte plus
  Lebensmittel-Datenbank mit Nährwerten); alle Rezepte im Bereich
  **Rezepte** zum Nachlesen
- Getränke-Grundversorgung: Wasser und Alkoholika pro Person/Tag,
  allgemeine Getränke und Knabbereien als Gesamtmengen
- Plausibilitäts-Checks (z. B. Frühstücke für alle Tage? Genug Wasser?)
  sowie Preis-, Gewichts- und Energie-Schätzung (kJ pro Person und Tag)

### Einkaufsliste

- Automatisch generierte, gebindegerundete Liste in 11 Rubriken,
  manuelle Posten und Spezialwünsche inklusive
- Gemeinsames Abhaken in Echtzeit mit Namensanzeige, Filter offen/erledigt
- Als Text teilen — kompakt zum Kopieren, z. B. fürs Handy beim Einkaufen

### Übergabe

- Erfassen, was die Gruppe bereits mitbringt (Vorrat), damit nichts doppelt
  gekauft wird; der Bestand wird von den Einkaufsmengen abgezogen
- Bestand als JSON exportieren/importieren oder als Text teilen

### Gruppenkasse

- Ausgaben in Euro buchen (Betrag, Kategorie, Tag, wer bezahlt hat),
  gleichmäßig auf die angehakten Personen aufteilen (z. B. Kinder beim
  Alkohol oder Spätankömmlinge abwählen)
- Salden mit vereinfachten oder paarweisen Überweisungsvorschlägen,
  Ausgleichszahlungen verbuchen, Auswertung nach Kategorie, Tag und Person
- Für alle sichtbares Buchungslog: wer hat wann welche Buchung eingetragen,
  bearbeitet oder gelöscht — auch nach dem Löschen bleibt der Eintrag
  nachvollziehbar
- Alle Beträge werden in Cent gespeichert; die Anteile einer Buchung
  ergeben immer exakt den Gesamtbetrag (Restcents gehen an die ersten
  Personen in der Liste)

### Gruppen, Teilen & Installation

- Pseudonyme Mitglieder mit optional abgesichertem Zugang (E-Mail/Passwort
  nur zur Absicherung und Wiederherstellung), Admin-Verwaltung und
  Gastpersonen ohne eigenes Konto
- Teilen per Einladungslink und als Text; JSON-Export/-Import der
  Gruppendaten als Sicherung oder zum Übertragen
- Installierbar als PWA; die App-Schale funktioniert offline, Änderungen
  synchronisieren sich beim nächsten Verbinden

## Sicherheitshinweis

Der Einladungslink ist wie ein Passwort zu behandeln: Wer ihn besitzt,
kann die Gruppe lesen und bearbeiten. Teile ihn nur mit Mitreisenden.

## Technik

- Frontend: React, TypeScript, Vite (PWA)
- Synchronisation: Firebase Realtime Database — jede Gruppe ist ein
  eigener, per Zufalls-ID geschützter Bereich unter einem Einladungslink;
  pseudonyme Firebase-Authentifizierung, optional mit E-Mail/Passwort
  absicherbar
- Hosting: GitHub Pages über GitHub Actions; keine bezahlte Infrastruktur
  nötig
- Der Lebensmittel- und Rezeptkatalog stammt aus dem Excel-Tool und wird
  als versionierter Datenbestand mit der App ausgeliefert

Die Benutzeroberfläche und diese Dokumentation sind deutsch; Code und
Planungsdokumente sind englisch.

## Entwicklungs- und Systemübersicht

Das Schaubild zeigt den Weg von der lokalen Entwicklung über CI bis zur
veröffentlichten App und den Datenfluss zur Laufzeit. Pull Requests und
Pushes starten Tests und Build; veröffentlicht wird ausschließlich ein
Push auf `main`.

```mermaid
flowchart LR
    dev["Developer"]
    ide["IDE<br/>VS Code / PyCharm"]
    local["Lokales Git-Repository<br/>React · TypeScript · Vite"]
    npm["Node.js 22 · npm<br/>dev / test / build"]
    github["GitHub<br/>Repository"]
    actions["GitHub Actions<br/>CI-Workflow"]
    test["Test-Job<br/>npm ci → npm test"]
    build["Build-Job<br/>npm ci → tsc -b → vite build"]
    artifact["Pages-Artefakt<br/>dist/"]
    pages["GitHub Pages<br/>statische App"]
    browser["Browser / installierte PWA"]
    worker["Service Worker<br/>App-Shell-Cache"]
    app["TravelHub-App<br/>React · Katalog · UI"]
    repos["Repositories<br/>src/data/"]
    localfirst["Local-first-Schicht<br/>IndexedDB-Cache + Outbox<br/>In-Memory-Fallback"]
    auth["Firebase Authentication<br/>anonym · optional E-Mail/Passwort"]
    rtdb["Firebase Realtime Database<br/>Gruppen · Regeln · Echtzeit"]
    firebasecfg["Firebase-Projektkonfiguration<br/>lokal: .env / .env.example<br/>CI: GitHub vars / secrets"]

    dev -->|"bearbeiten"| ide
    ide -->|"Dateien ändern"| local
    local -->|"npm run dev · npm test · npm run build"| npm
    npm -->|"Vite-Devserver / lokaler Build"| ide
    dev -->|"git commit"| local
    local -->|"git push / Pull Request"| github
    github -->|"push · pull_request · manuell"| actions
    actions --> test -->|"needs: test"| build
    build -->|"nur Push auf main"| artifact
    artifact -->|"deploy-pages"| pages
    pages -->|"App-Dateien ausliefern"| browser
    browser --> worker
    worker -->|"cached App-Shell"| app
    browser -->|"online: App laden"| app
    app --> repos --> localfirst
    localfirst -->|"Cache zuerst; lokale Änderungen sofort anzeigen"| app
    localfirst -->|"online: Outbox synchronisieren"| rtdb
    rtdb -->|"Echtzeit-Updates"| localfirst
    app <-->|"Anmeldung / Identität"| auth
    firebasecfg -.->|"Build-Konfiguration"| npm
    firebasecfg -.->|"Build-Konfiguration"| build
    auth --> rtdb
```

`src/data/` kapselt den Datenzugriff: UI-Komponenten sprechen mit den
Repositories statt direkt mit Firebase. Gruppenänderungen werden lokal
gecached und bei fehlender Verbindung in einer Outbox vorgemerkt; bei
Verbindungsrückkehr synchronisieren sie mit der Realtime Database.
Der Service Worker cached die App-Shell für einen Offline-Neustart nach
dem ersten Online-Besuch. Firebase- und Authentifizierungsverkehr wird
nicht vom Service Worker zwischengespeichert.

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
des Maintainers).

## Rechtliches

- [Datenschutzerklärung](docs/legal/datenschutz.md)
- [Nutzungsbedingungen](docs/legal/nutzung.md)

## Lizenz

MIT — siehe [LICENSE](LICENSE).
