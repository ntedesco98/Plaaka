import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Logo } from '@/components/Logo';
import { MobileOnlyNotice } from '@/components/MobileOnlyNotice';
import { ThemeSwitcher } from '@/components/ThemeSwitcher';
import { axeViolations } from '@/test/axe';
import HomePage from './page';

describe('home page', () => {
  it('has no WCAG A/AA violations', async () => {
    const { container } = render(<HomePage />);
    expect(await axeViolations(container)).toEqual([]);
  });
  it('has a single h1', () => {
    render(<HomePage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});

describe('theme switcher', () => {
  it('is an accessible radio group that applies the theme', async () => {
    const { container } = render(<ThemeSwitcher initial="system" />);
    expect(await axeViolations(container)).toEqual([]);
    const group = screen.getByRole('group', { name: 'Theme' });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    await userEvent.click(screen.getByRole('radio', { name: 'System' }));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });
  it('is keyboard operable with arrow keys', async () => {
    render(<ThemeSwitcher initial="light" />);
    screen.getByRole('radio', { name: 'Light' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
  });
});

describe('logo', () => {
  it('exposes an accessible name by default', () => {
    render(<Logo />);
    expect(screen.getByRole('img', { name: 'Plaaka' })).toBeInTheDocument();
  });
  it('can be decorative', () => {
    const { container } = render(<Logo label={null} />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('mobile-only notice', () => {
  it('explains why and is accessible', async () => {
    const { container } = render(<MobileOnlyNotice feature="Messaging" />);
    expect(screen.getByRole('heading', { name: 'Messaging: only in the Plaaka app' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
