import React from 'react';
import { screen } from '@testing-library/react';
import { SectionHeading } from '../SectionHeading';
import { makePageValue, renderInPage } from '../../__tests__/renderPage';

describe('SectionHeading', () => {
  test('is an h3 in the two-column inspector, under its h2 title', () => {
    renderInPage(<SectionHeading id="servers">Media servers</SectionHeading>);
    expect(screen.getByRole('heading', { level: 3, name: 'Media servers' })).toHaveAttribute('id', 'servers');
  });

  test('is an h2 on a detail screen, under its h1 title', () => {
    renderInPage(<SectionHeading id="servers">Media servers</SectionHeading>, { value: makePageValue({ twoColumn: false }) });
    expect(screen.getByRole('heading', { level: 2, name: 'Media servers' })).toBeInTheDocument();
  });
});
