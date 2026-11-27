import { fireEvent, render, screen } from '@testing-library/react-native';
import { minTouchTarget } from '@plaaka/tokens';
import { StyleSheet, AccessibilityInfo } from 'react-native';
import { ThemeSwitcher } from '@/components/ThemeSwitcher';
import { Logo } from '@/components/Logo';
import { ThemeProvider } from '@/theme/ThemeProvider';

const wrap = async (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('ThemeSwitcher', () => {
  it('is a labelled radio group with checked state', async () => {
    await wrap(<ThemeSwitcher />);
    // The group container is intentionally not an accessible leaf (that would hide the radios
    // from VoiceOver), so it is found by label rather than by role query.
    expect(screen.getByLabelText('Theme').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getByRole('radio', { name: 'System' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('radio', { name: 'Dark' }).props.accessibilityState).toMatchObject({ checked: false });
  });

  it('changes theme and announces it', async () => {
    const spy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await wrap(<ThemeSwitcher />);
    await fireEvent.press(screen.getByRole('radio', { name: 'Dark' }));
    expect(screen.getByRole('radio', { name: 'Dark' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(spy).toHaveBeenCalledWith('Dark theme');
  });

  it('meets the 44pt minimum touch target', async () => {
    await wrap(<ThemeSwitcher />);
    for (const radio of screen.getAllByRole('radio')) {
      const style = StyleSheet.flatten(radio.props.style);
      expect(style.minHeight).toBeGreaterThanOrEqual(minTouchTarget);
      expect(style.minWidth).toBeGreaterThanOrEqual(minTouchTarget);
    }
  });
});

describe('Logo', () => {
  it('is an image with an accessible name', async () => {
    await wrap(<Logo />);
    expect(screen.getByRole('image', { name: 'Plaaka' })).toBeTruthy();
  });
  it('can be hidden from screen readers', async () => {
    await wrap(<Logo variant="mark" label={null} />);
    expect(screen.queryByRole('image')).toBeNull();
  });
});
