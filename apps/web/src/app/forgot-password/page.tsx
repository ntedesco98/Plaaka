import type { Metadata } from 'next';
import { ForgotPassword } from './ForgotPassword';

export const metadata: Metadata = { title: 'Reset password' };

export default function ForgotPasswordPage() {
  return (
    <div className="narrow">
      <ForgotPassword />
    </div>
  );
}
