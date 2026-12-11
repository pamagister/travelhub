# travelhub

Gemeinsame Reiseplanung für Crews und Reisegruppen: Essen planen,
Einkaufsliste automatisch erzeugen und zusammen einkaufen — ohne Konten,
direkt im Browser und als installierbare Web-App (PWA).

TravelHub führt das bewährte Excel-Planungstool für größere Reisegruppen
in eine Web-App über: Statt Rezepte und Mengen in Tabellen zu pflegen,
wählst du für eure Reise einfach aus, wie oft jedes Gericht auf den Tisch
kommt — die Einkaufsliste entsteht daraus von selbst.

## So funktioniert's

1. **Gruppe erstellen & Link teilen** — keine Registrierung nötig. Wer den
   Link hat, kann mitmachen und Änderungen in Echtzeit sehen.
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
- Plausibilitäts-Checks (z. B. Frühstücke für alle Tage? Genug Wasser?)
  sowie Preis-, Gewichts- und Energie-Schätzung (kJ pro Person und Tag)
- Teilen per Link und als Text, JSON-Export/-Import der Gruppendaten
- Installierbar als PWA; die App-Schale funktioniert offline

## Roadmap

- Tagesbezogener Essensplan (statt reiner Zählung)
- Rezepte und Lebensmittel selbst pflegen/erweitern
- Gemeinsame Packlisten mit Zuständigkeiten
- Geteilte Ausgaben mit Ausgleichsrechnung („wer schuldet wem“)
- PDF- und Excel-Export

## Technik

- Frontend: React, TypeScript, Vite (PWA)
- Synchronisation: Firebase Realtime Database — jede Gruppe ist ein
  eigener, per Zufalls-ID geschützter Bereich unter einem Einladungslink;
  keine Benutzerkonten, keine öffentlichen Gruppenlisten
- Hosting: GitHub Pages über GitHub Actions; keine bezahlte Infrastruktur nötig
- Der Lebensmittel- und Rezeptkatalog stammt aus dem Excel-Tool und wird
  als versionierter Datenbestand mit der App ausgeliefert

Die Benutzeroberfläche und diese Dokumentation sind deutsch; Code und
Planungsdokumente sind englisch.

## Sicherheitshinweis

Der Einladungslink ist wie ein Passwort zu behandeln: Wer ihn besitzt,
kann die Gruppe lesen und bearbeiten. Teile ihn nur mit Mitreisenden.

## Lizenz

MIT — siehe [LICENSE](LICENSE).
