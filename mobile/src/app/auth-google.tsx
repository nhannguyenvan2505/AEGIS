import { Redirect } from 'expo-router';
import { useAuth } from '../state/AuthContext';

export default function Page() {
  const { session } = useAuth();
  return <Redirect href={session ? '/' : '/login'} />;
}
