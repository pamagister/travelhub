/**
 * Shared category icons for the planning and shopping views.
 *
 * The shopping list already uses these emojis as category decorations; the
 * planning reuses the same map for overlapping category names so both
 * screens stay visually consistent. Entries that only exist in planning
 * (Frühstück, Abendessen, Drinks, the separate snack-purchase panel) use
 * matching food/drink glyphs.
 */
export const CATEGORY_ICONS: Record<string, string> = {
  Frühstück: '🥣',
  Abendessen: '🍽️',
  Drinks: '🍹',
  Getränke: '🥤',
  Grundnahrungsmittel: '🌾',
  Zwischenmahlzeit: '🥪',
  Snacks: '🍿',
  'Snacks und Fingerfood': '🍿',
  Backwaren: '🥐',
  Gebäck: '🥐',
  Konserven: '🥫',
  Molkereiprodukte: '🧀',
  'Fleisch- und Wurstwaren': '🥩',
  Gemüse: '🥕',
  Obst: '🍎',
  'Öl und Saucen': '🫒',
  Gewürze: '🧂',
  'Non-Food': '🧻',
  Sonstiges: '🧺',
};