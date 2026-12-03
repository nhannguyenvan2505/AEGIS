import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '../state/AuthContext';
import { DemoProvider } from '../state/DemoContext';
import { FarmWorkspaceProvider } from '../features/farms/FarmWorkspace';
import { IotPreviewProvider } from '../features/prediction/IotPreviewContext';
import { ProfileProvider } from '../features/profile/ProfileContext';
import { PushNotifications } from '../features/push/PushNotifications';
export default function Layout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <PushNotifications />
        <DemoProvider>
          <ProfileProvider>
            <IotPreviewProvider>
              <FarmWorkspaceProvider>
                <StatusBar
                  style="dark"
                  hidden={false}
                  translucent={false}
                  backgroundColor="#f6f7f5"
                />
                <Stack
                  screenOptions={{
                    headerShown: false,
                    animation: 'fade',
                    animationDuration: 140,
                    freezeOnBlur: true,
                    contentStyle: { backgroundColor: '#f6f7f5' },
                  }}
                />
              </FarmWorkspaceProvider>
            </IotPreviewProvider>
          </ProfileProvider>
        </DemoProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
