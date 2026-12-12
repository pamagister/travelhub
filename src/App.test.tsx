import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('App landing page', () => {
  it('renders the TravelHub landing page and its primary actions', () => {
    render(<App />);
    expect(screen.getByText('TravelHub')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Weniger organisieren\. Mehr erleben\./ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Meine Gruppen auf diesem Gerät' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Neue Gruppe erstellen/ }),
    ).toBeInTheDocument();
  });
});
