/*
 * Glass by Konstantin Filatov
 * Source: https://www.svgrepo.com/svg/521687/glass/
 * License: CC Attribution — https://www.svgrepo.com/page/licensing/#CC%20Attribution
 * Author/source link: https://www.figma.com/@thinkcly
 * Uploaded to: SVG Repo, www.svgrepo.com, Generator: SVG Repo Mixer Tools
 *
 * Quantity glyphs for the survey drink rows: a little-filled glass
 * (little), a half-filled glass (medium) and a full glass (much).
 * The `none` glyph (empty glass) is kept as a template; no selection is
 * the default now and none of the three buttons renders it.
 *
 * The glass outline is centred on (12, 12) with a 2 px round stroke and
 * uses `currentColor`; the liquid fill is clipped to the glass and also
 * uses `currentColor`, so the vote button supplies the colour (theme
 * tone). The fill level mimics a battery charge indicator inside the cup.
 */
import { useId } from 'react';

export type DrinkQuantityIconKind = 'none' | 'little' | 'medium' | 'much';

const GLASS_PATH =
  'M7 3h10l-1 16.2a2 2 0 0 1-1.9 1.7h-4.2a2 2 0 0 1-1.9-1.7L7 3Z';

/** Liquid surface y position: top of the glass -> little -> medium -> full. */
const LIQUID_LEVEL: Record<Exclude<DrinkQuantityIconKind, 'none'>, number> = {
  little: 17,
  medium: 12.5,
  much: 4,
};

export function DrinkQuantityIcon({
  kind,
  className,
}: {
  kind: DrinkQuantityIconKind;
  className?: string;
}) {
  const clipId = `drink-glass-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const level = kind === 'none' ? 0 : LIQUID_LEVEL[kind];

  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={clipId}>
          <path d={GLASS_PATH} />
        </clipPath>
      </defs>
      {kind !== 'none' && (
        <g clipPath={`url(#${clipId})`}>
          <rect
            x="6"
            y={level}
            width="12"
            height="18"
            fill="currentColor"
          />
        </g>
      )}
      <path
        d={GLASS_PATH}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default DrinkQuantityIcon;
