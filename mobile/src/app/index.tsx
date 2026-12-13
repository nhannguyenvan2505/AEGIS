import { Redirect } from 'expo-router';
import { DashboardScreen } from '../features/dashboard/DashboardScreen';
import { useAuth } from '../state/AuthContext';

export default function Page() {
  const { pendingPasswordSetupToken } = useAuth();
  // A new Google account is offered a password before it reaches the home screen.
  if (pendingPasswordSetupToken) return <Redirect href="/set-initial-password" />;
  return <DashboardScreen />;
}
