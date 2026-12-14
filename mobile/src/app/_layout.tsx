import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../state/AuthContext';
import { DemoProvider } from '../state/DemoContext';
import { FarmWorkspaceProvider } from '../features/farms/FarmWorkspace';
import { IotPreviewProvider } from '../features/prediction/IotPreviewContext';
import { ProfileProvider } from '../features/profile/ProfileContext';
import { PushNotifications } from '../features/push/PushNotifications';
import { s } from '../styles/generated/styles';

// Every route except login, register, forgot-password and auth-google belongs in this list.
const signedInRoutes = [
  'index',
  'alerts',
  'analysis',
  'analysis/[plotId]',
  'camera',
  'change-password',
  'diagnosis',
  'farms',
  'followups',
  'history',
  'history/[analysisId]',
  'notifications',
  'notifications/[alertId]',
  'profile',
  'profile/details',
  'profile/edit',
  'recommendations',
  'reports',
  'set-initial-password',
];

function AppStack() {
  const { session, ready } = useAuth();
  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'fade',
          animationDuration: 140,
          freezeOnBlur: true,
          contentStyle: { backgroundColor: '#f6f7f5' },
        }}
      >
        <Stack.Protected guard={!!session}>
          {signedInRoutes.map(name => (
            <Stack.Screen key={name} name={name} />
          ))}
        </Stack.Protected>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="login" />
          <Stack.Screen name="register" />
          <Stack.Screen name="forgot-password" />
        </Stack.Protected>
      </Stack>
      {/* Covers the login screen while a saved session is being restored. */}
      {!ready && (
        <View style={s.authBoot}>
          <ActivityIndicator size="large" color="#ffffff" />
        </View>
      )}
    </>
  );
}

export default function Layout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <DemoProvider>
          <ProfileProvider>
            <IotPreviewProvider>
              <FarmWorkspaceProvider>
                <StatusBar style="dark" hidden={false} />
                <AppStack />
              </FarmWorkspaceProvider>
            </IotPreviewProvider>
          </ProfileProvider>
        </DemoProvider>
        {/* After the navigator, so a tapped push can only navigate once it is mounted. */}
        <PushNotifications />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
