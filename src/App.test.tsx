import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('App placeholder shell', () => {
  it('renders the TravelHub heading and the German placeholder sentence', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'TravelHub' })).toBeInTheDocument();
    expect(
      screen.getByText('Die Planungsfunktionen für eure Reise folgen in Kürze.'),
    ).toBeInTheDocument();
  });
});
