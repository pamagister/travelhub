/**
 * Per-section help texts for the lightbulb panel in the group menu
 * toolbar. Only area-level explanations live here (what the section
 * is for, how it works, caveats); field-level hints stay next to the
 * control they describe. Content switches with the current section.
 */
import type { ReactNode } from 'react';
import { PwaInstallHint } from '../../components/PwaInstallHint';

export interface SectionHelpEntry {
  /** Purpose sentence shown under the heading. */
  purpose: string;
  /** Short bullet groups: heading + items. */
  groups: readonly { heading: string; items: readonly string[] }[];
}

export const SECTION_HELP: Record<string, SectionHelpEntry> = {
  start: {
    purpose:
      'Willkommen bei TravelHub: Die App begleitet dich von der Reisevorbereitung bis zur Übergabe der Lebensmittel an die nächste Crew. Sie wurde mit Liebe entwickelt und soll dich und deine Mitreisenden unterstützen.',
    groups: [
      {
        heading: 'So geht’s',
        items: [
          'Auf der Startseite findest du einen Überblick über die Planung: Ess- und Trinkgewohnheiten, Mitbringliste, geplante Rezepte und alle Ausgaben der Gruppe.',
          'Mit einem Klick gelangst du in den jeweiligen Bereich. Erledigte Schritte zeigen ein ✓.',
        ],
      },
      {
        heading: 'Gut zu wissen',
        items: [
          'Ob ein Schritt offen ist, hängt teils von dir ab (z. B. deine eigenen Angaben in der Abstimmung).',
        ],
      },
    ],
  },
  umfrage: {
    purpose:
      'In der Abstimmung sagst du, was du isst und trinkst, stimmst über Gerichte ab und übernimmst Mitbring-Aufgaben.',
    groups: [
      {
        heading: 'So geht’s',
        items: [
          'Ernährung und Getränke sind deine 17 Pflichtangaben – sie steuern die Planung.',
          'Gerichte sind optional: Favorit oder Veto, ohne Wertung gilt neutral.',
          'Bei Mitbringen übernimmst du Teilmengen der ausgeschriebenen Gegenstände.',
        ],
      },
      {
        heading: 'Gut zu wissen',
        items: [
          'Die Statistik zählt alle Antworten anonym zusammen – ohne Namen.',
          'Getränke werden gewichtet: keine Auswahl = 0, wenig = 1, mittel = 2, viel = 3.',
        ],
      },
    ],
  },
  auswahl: {
    purpose:
      'Die Menüplanung legt fest, was wann gegessen und getrunken wird – daraus entsteht die Einkaufsliste.',
    groups: [
      {
        heading: 'So geht’s',
        items: [
          'Wähle pro Tag das passende Frühstück, Snacks, Abendessen und Drinks.',
          'Die Plausibilitätsprüfung oben vergleicht deine Auswahl mit Reisetagen und Wasserziel.',
          'Die Statistik im selben Kästchen zeigt Kosten, Gewicht und Energie pro Person und Tag.',
        ],
      },
      {
        heading: 'Gut zu wissen',
        items: [
          'Getränke- und Non-Food-Mengen lassen sich direkt anpassen.',
          '„Zu schmecken“-Zutaten ohne Menge zählen nicht in Gewicht und Kosten mit.',
        ],
      },
    ],
  },
  einkaufsliste: {
    purpose:
      'Die Einkaufsliste ist die aus der Planung abgeleitete, abhakbare Liste zum Einkaufen.',
    groups: [
      {
        heading: 'So geht’s',
        items: [
          'Hake erledigte Posten ab – der Stand gilt für die ganze Gruppe.',
          'Eigene Wünsche ergänzt du unten; sie erscheinen in der Liste wie Katalogposten.',
          'Teilen kopiert die Liste als Text (z. B. fürs Handy beim Einkaufen).',
        ],
      },
      {
        heading: 'Gut zu wissen',
        items: [
          '„Ausgeschlossen“ blendet Posten aus der Liste aus, ohne die Planung zu ändern.',
          'Bereits vorhandener Bestand aus der Übergabe wird von den Mengen abgezogen.',
        ],
      },
    ],
  },
  uebergabe: {
    purpose:
      'In der Übergabe erfasst du, was die Gruppe bereits mitbringt (Vorrat), damit es nicht doppelt gekauft wird.',
    groups: [
      {
        heading: 'So geht’s',
        items: [
          'Tippe die tatsächlichen Bestandsmengen ein – sie werden sofort gespeichert.',
          'Export lädt den Bestand als JSON-Datei, Import spielt eine solche Datei wieder ein.',
          'Der Papierkorb-Button setzt den gesamten Bestand auf 0.',
        ],
      },
      {
        heading: 'Gut zu wissen',
        items: [
          'Importierte Mengen werden zum vorhandenen Bestand addiert – nicht ersetzt.',
          'Artikel werden über ihre Kennung zugeordnet; Unbekanntes wird als neue Position angelegt.',
          'Erfasster Bestand wird vom Einkaufsbedarf in der Einkaufsliste abgezogen.',
        ],
      },
    ],
  },
  kasse: {
    purpose:
      'Die Gruppenkasse hält fest, wer was bezahlt hat, und gleicht die Salden am Ende aus.',
    groups: [
      {
        heading: 'So geht’s',
        items: [
          'Buche jede Ausgabe mit Betrag, Zahler:in und Beteiligten.',
          '„Wer schuldet wem?“ zeigt die offenen Überweisungen – als bezahlt markieren gleicht die Salden aus.',
          'Die Auswertung schlüsselt Ausgaben nach Kategorie, Tag und Person auf.',
        ],
      },
      {
        heading: 'Gut zu wissen',
        items: [
          'Alle sehen dieselbe Kasse. Buchungen bleiben bearbeitbar, Änderungen bleiben im Buchungslog sichtbar.',
          'Quittungen am besten aufbewahren.',
        ],
      },
    ],
  },
  anleitungen: {
    purpose:
      'Die Rezepte zeigen Zutaten und Zubereitung der ausgewählten Gerichte und Drinks.',
    groups: [
      {
        heading: 'So geht’s',
        items: [
          'Öffne ein Gericht für die vollständige Anleitung mit Zutaten für die geplante Anzahl.',
        ],
      },
      {
        heading: 'Gut zu wissen',
        items: [
          'Ausgewählt wird in der Menüplanung; hier erscheint nur diese Auswahl.',
          'Zutaten ohne Menge („nach Geschmack“) werden ohne Zahl angezeigt.',
        ],
      },
    ],
  },
  einstellungen: {
    purpose:
      'Hier verwaltest du deinen Zugang, die Gruppe und Reise, die Mitglieder und die Sicherung.',
    groups: [
      {
        heading: 'So geht’s',
        items: [
          'Sichere deinen Zugang mit E-Mail und Passwort – dann bleibt er nach einem Gerätewechsel erhalten.',
          'Der Einladungslink gibt Neuen Zugang zur Gruppe; nur Admins können Zugänge schließen.',
          'Die Anzahl bei „Personen“ unter „Gruppe und Reise“ steuert die Essenmengen-Berechnung; sie ist unabhängig von der Zahl der Mitglieder in der Gruppe.',
          'Export lädt eine Sicherungsdatei der ganzen Gruppe (JSON).',
        ],
      },
      {
        heading: 'Gut zu wissen',
        items: [
          'Die Geräte-ID hilft einem Admin, deinen Zugang einer bestehenden Mitgliedschaft zuzuordnen.',
          'Gruppe löschen ist unwiderruflich – die Warnung an der Kachel erklärt die Folgen.',
        ],
      },
    ],
  },
};

export interface SectionHelpPanelProps {
  /** Section id as used by the group menu. */
  section: string;
  /** Display label of the section (for the heading). */
  label: string;
}

/** In-flow help panel rendered below the menu toolbar. */
export function SectionHelpPanel({ section, label }: SectionHelpPanelProps): ReactNode {
  const entry = SECTION_HELP[section];
  if (!entry) return null;
  return (
    <section className="panel section-help-panel" id="section-help-panel" aria-label={`Hilfe zu ${label}`}>
      <h2>Hilfe · {label}</h2>
      <p>{entry.purpose}</p>
      {entry.groups.map((group) => (
        <div key={group.heading}>
          <h3>{group.heading}</h3>
          <ul>
            {group.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
      {section === 'start' && <PwaInstallHint variant="help" />}
      {section === 'start' && <div className="support-developer"><h3>TravelHub unterstützen</h3><p>TravelHub bleibt kostenlos. Wenn Dir das Projekt gefällt, kannst Du die Entwicklung freiwillig mit einem Kaffee unterstützen. Daraus entstehen keine Vorteile oder zusätzlichen Ansprüche.</p><a href="https://www.paypal.com/paypalme/PaulDD" target="_blank" rel="noreferrer">Dem Entwickler einen Kaffee ausgeben</a></div>}
    </section>
  );
}
