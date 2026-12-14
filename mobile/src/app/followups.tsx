import { router } from 'expo-router';
import { Text } from 'react-native';
import { Screen } from '../components/Screen';
import { Button } from '../components/UI';
import { TaskScreen } from '../features/tasks/TaskScreen';
import { useAuth } from '../state/AuthContext';

export default function Page() {
  const { session, error } = useAuth();
  return session ? (
    <TaskScreen key={session.access_token} token={session.access_token} />
  ) : (
    <Screen title="Nhiệm vụ" showBadge={false}>
      <Text>{error || 'Đăng nhập để xem nhiệm vụ của bạn.'}</Text>
      <Button title="Đăng nhập" onPress={() => router.navigate('/login')} />
    </Screen>
  );
}
