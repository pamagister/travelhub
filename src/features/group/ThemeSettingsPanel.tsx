import { useState } from 'react';

import { DisclosureToggle } from '../../components/DisclosureToggle';
import {
  getThemePreference,
  setThemePreference,
  type ThemePreference,
} from '../../theme';

export default function ThemeSettingsPanel() {
  const [preference, setPreference] = useState<ThemePreference>(
    () => getThemePreference(),
  );

  const choose = (next: ThemePreference) => {
    setPreference(next);
    setThemePreference(next);
  };

  return (
    <section className="panel settings-panel theme-settings-panel" aria-labelledby="theme-settings-heading">
      <details className="category-section">
        <summary className="category-summary">
          <h2 id="theme-settings-heading">🔅 Darstellung</h2>
          <DisclosureToggle />
        </summary>
        <fieldset className="theme-options">
          <legend>Farbmodus</legend>
          {([
            ['system', 'System'],
            ['light', 'Hell'],
            ['dark', 'Dunkel'],
          ] as const).map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="theme-preference"
                value={value}
                checked={preference === value}
                onChange={() => choose(value)}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <p className="muted">Mit „System“ folgt TravelHub der Darstellungseinstellung deines Geräts.</p>
      </details>
    </section>
  );
}
