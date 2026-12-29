import { Icon } from '@/components/icon';
import { BlurView } from 'expo-blur';
import { Redirect, Tabs } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { IconName } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { useResponsive } from '@/lib/responsive';
import { useApp } from '@/store/app-store';
import { colors } from '@/theme';

const TABS: { name: string; title: string; icon: IconName; iconActive: IconName }[] = [
  { name: 'index', title: 'Início', icon: 'home-outline', iconActive: 'home' },
  { name: 'explore', title: 'Buscar', icon: 'search-outline', iconActive: 'search' },
  { name: 'bookings', title: 'Agenda', icon: 'calendar-outline', iconActive: 'calendar' },
  { name: 'favorites', title: 'Favoritos', icon: 'heart-outline', iconActive: 'heart' },
  { name: 'profile', title: 'Perfil', icon: 'person-outline', iconActive: 'person' },
];

export default function TabsLayout() {
  const { user, bookings } = useApp();
  // Tablet e desktop: navegação vira uma barra lateral escura, como no painel admin.
  const { isTablet: side, isDesktop, isFramed } = useResponsive();
  const insets = useSafeAreaInsets();
  if (!user) return <Redirect href="/welcome" />;
  const upcoming = bookings.filter((b) => b.status === 'confirmado').length;

  return (
    <Tabs
      screenListeners={{ tabPress: () => haptic.selection() }}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: side ? 'rgba(255,255,255,0.6)' : '#8E8E93',
        // lineHeight explícito: sem ele a web corta a parte de baixo das letras (g, p, ç) no rótulo.
        tabBarLabelStyle: { fontSize: side ? 11 : 10, lineHeight: 14, fontWeight: '600' },
        tabBarPosition: side ? 'left' : 'bottom',
        tabBarVariant: side ? 'material' : 'uikit',
        tabBarLabelPosition: side ? (isDesktop ? 'beside-icon' : 'below-icon') : isFramed ? 'below-icon' : undefined,
        tabBarStyle: side
          ? { backgroundColor: colors.black, borderRightWidth: 0, width: isDesktop ? 232 : 96, minWidth: 0, paddingTop: 16 }
          : {
              position: 'absolute',
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: colors.separator,
              backgroundColor: Platform.OS === 'ios' ? 'transparent' : 'rgba(255,255,255,0.98)',
              elevation: 0,
              // Web/PWA: a barra ganha altura para ícone + rótulo + a área do indicador de início do iPhone.
              ...(Platform.OS === 'web' ? { height: 60 + insets.bottom, paddingTop: 4 } : null),
            },
        tabBarBackground: () =>
          side ? (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.black }]} />
          ) : Platform.OS === 'ios' ? (
            <BlurView tint="systemChromeMaterialLight" intensity={100} style={StyleSheet.absoluteFill} />
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255,255,255,0.96)' }]} />
          ),
      }}>
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarBadge: t.name === 'bookings' && upcoming > 0 ? upcoming : undefined,
            tabBarBadgeStyle: { backgroundColor: colors.brand, fontSize: 10 },
            tabBarIcon: ({ color, focused }) => <Icon name={focused ? t.iconActive : t.icon} size={24} color={color as string} />,
          }}
        />
      ))}
    </Tabs>
  );
}
