import { fireEvent, render, screen } from '@testing-library/react-native';
import { Logo } from '@/components/Logo';
import { ThemeProvider } from '@/theme/ThemeProvider';

const wrap = async (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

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

void fireEvent;
