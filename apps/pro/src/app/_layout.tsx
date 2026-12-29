import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ProProvider, usePro } from '@/store/pro-store';
import { DesktopFrame } from '@/components/desktop-frame';
import { BrandLoading, EnteringOverlay } from '@/components/emblem';
import { useAppFonts } from '@/lib/fonts';
import { listenPushTaps } from '@/lib/notifications';
import { colors } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

function RootStack() {
  const { ready: dataReady } = usePro();
  const fontsReady = useAppFonts();
  const ready = dataReady && fontsReady;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  useEffect(() => (ready ? listenPushTaps() : undefined), [ready]);
  // No celular a tela de abertura nativa cobre esta espera; na web, quem aparece é o emblema.
  if (!ready) return <BrandLoading />;

  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: 'default' }}>
        <Stack.Screen name="welcome" options={{ animation: 'fade', contentStyle: { backgroundColor: colors.black } }} />
        <Stack.Screen name="auth" options={{ presentation: 'modal' }} />
        <Stack.Screen name="pending" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="new-appointment" options={{ presentation: 'modal' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.black }}>
      <DesktopFrame appName="Tesourinha Pro">
        <SafeAreaProvider>
          <ProProvider>
            <RootStack />
            <EnteringOverlay />
          </ProProvider>
        </SafeAreaProvider>
      </DesktopFrame>
    </GestureHandlerRootView>
  );
}
