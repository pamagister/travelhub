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

  it('draws drink quantities as glasses with a liquid level', () => {
    const glassPath =
      'M7 3h10l-1 16.2a2 2 0 0 1-1.9 1.7h-4.2a2 2 0 0 1-1.9-1.7L7 3Z';
    const glassPathOf = (svg: SVGSVGElement): SVGPathElement | null => {
      const found = Array.from(svg.children).find(
        (child) =>
          child.tagName.toLowerCase() === 'path' &&
          child.getAttribute('d') === glassPath,
      );
      return (found as SVGPathElement | undefined) ?? null;
    };

    const none = svgOf(<DrinkQuantityIcon kind="none" />);
    expect(none).toHaveAttribute('viewBox', '0 0 24 24');
    expect(none).toHaveAttribute('aria-hidden', 'true');
    expect(glassPathOf(none)).not.toBeNull();
    expect(none.querySelector('rect')).toBeNull();

    const little = svgOf(<DrinkQuantityIcon kind="little" />);
    expect(glassPathOf(little)).not.toBeNull();
    expect(little.querySelector('rect')).toHaveAttribute('y', '17');
    expect(little.querySelector('rect')).toHaveAttribute('fill', 'currentColor');

    const medium = svgOf(<DrinkQuantityIcon kind="medium" />);
    expect(medium.querySelector('rect')).toHaveAttribute('y', '12.5');

    const much = svgOf(<DrinkQuantityIcon kind="much" />);
    expect(much.querySelector('rect')).toHaveAttribute('y', '4');

    // All states share the same glass outline; only the fill level differs.
    for (const icon of [none, little, medium, much]) {
      expect(icon.querySelectorAll('circle')).toHaveLength(0);
      expect(icon.querySelectorAll('path')).toHaveLength(2); // clip + outline
    }
  });
});