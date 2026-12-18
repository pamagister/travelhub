import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import DishVoteIcon from './DishVoteIcons';
import DrinkQuantityIcon from './DrinkQuantityIcons';

function svgOf(element: React.ReactElement): SVGSVGElement {
  const { container } = render(element);
  return container.querySelector('svg') as SVGSVGElement;
}

describe('survey vote icons', () => {
  it('uses the DisclosureToggle geometry for the dish glyphs', () => {
    const veto = svgOf(<DishVoteIcon kind="veto" />);
    expect(veto).toHaveAttribute('viewBox', '0 0 24 24');
    expect(veto).toHaveAttribute('aria-hidden', 'true');
    expect(veto.querySelector('path')).toHaveAttribute('d', 'M5 12h14');

    const neutral = svgOf(<DishVoteIcon kind="neutral" />);
    const circle = neutral.querySelector('circle') as SVGCircleElement;
    expect(circle).toHaveAttribute('cx', '12');
    expect(circle).toHaveAttribute('cy', '12');
    expect(circle).toHaveAttribute('r', '7.5');

    const prefer = svgOf(<DishVoteIcon kind="prefer" />);
    expect(prefer.querySelectorAll('circle')).toHaveLength(0);
    expect(prefer.querySelector('path')).toHaveAttribute(
      'd',
      'M12 5v14M5 12h14',
    );
  });

  it('draws the drink quantities centered on the same grid', () => {
    // The struck-through `none` glyph is kept as a template for later,
    // even though no selection (nothing rendered) is the default now.
    const none = svgOf(<DrinkQuantityIcon kind="none" />);
    expect(none.querySelectorAll('circle')).toHaveLength(1);
    expect(none.querySelector('path')).toHaveAttribute('d', 'M6 18 18 6');

    const little = svgOf(<DrinkQuantityIcon kind="little" />);
    expect(little.querySelectorAll('circle')).toHaveLength(1);
    const quarter = little.querySelector('path') as SVGPathElement;
    expect(quarter).toHaveAttribute(
      'd',
      'M12 12 12 4.5a7.5 7.5 0 0 0 -7.5 7.5z',
    );
    expect(quarter).toHaveAttribute('fill', 'currentColor');
    expect(quarter).toHaveAttribute('stroke', 'none');

    const medium = svgOf(<DrinkQuantityIcon kind="medium" />);
    expect(medium.querySelectorAll('circle')).toHaveLength(1);
    const half = medium.querySelector('path') as SVGPathElement;
    expect(half).toHaveAttribute('fill', 'currentColor');
    expect(half).toHaveAttribute('stroke', 'none');

    const much = svgOf(<DrinkQuantityIcon kind="much" />);
    expect(much.querySelectorAll('circle')).toHaveLength(1);
    const filled = much.querySelector('circle') as SVGCircleElement;
    expect(filled).toHaveAttribute('fill', 'currentColor');
    expect(filled).toHaveAttribute('stroke', 'none');
  });
});