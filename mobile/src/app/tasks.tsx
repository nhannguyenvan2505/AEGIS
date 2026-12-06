import { router } from 'expo-router';
import { ActivityIndicator, Text } from 'react-native';
import { Screen } from '../components/Screen';
import { Button } from '../components/UI';
import { colors } from '../constants/theme';
import { TasksScreen } from '../features/tasks/TasksScreen';
import { useAuth } from '../state/AuthContext';

export default function TasksPage() {
  const { ready, session } = useAuth();
  if (session) return <TasksScreen key={session.user.id} userId={session.user.id} />;

  return (
    <Screen title="Nhiệm vụ">
      {ready ? (
        <>
          <Text>Đăng nhập để xem và lưu nhiệm vụ của bạn.</Text>
          <Button title="Đăng nhập" onPress={() => router.navigate('/login')} />
        </>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel="Đang khôi phục phiên" />
      )}
    </Screen>
  );
}
