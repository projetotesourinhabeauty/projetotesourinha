import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Emblem } from '@/components/emblem';
import { Button, Text } from '@/components/ui';
import { heroPhotos } from '@/data/imagery';
import { colors, spacing } from '@/theme';
import { centered, READING_MAX } from '@/lib/responsive';

const PILLARS = ['Beleza', 'Educação', 'Oportunidade', 'Impacto Social'];

export default function Welcome() {
  const insets = useSafeAreaInsets();
  const fade = useRef(new Animated.Value(0)).current;
  const rise = useRef(new Animated.Value(24)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.spring(rise, { toValue: 0, useNativeDriver: true, speed: 6, bounciness: 4 }),
    ]).start();
  }, [fade, rise]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.black }}>
      <StatusBar style="light" />
      <Image source={{ uri: heroPhotos.welcomeClient(1200) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={400} />
      <LinearGradient colors={['rgba(11,11,12,0.55)', 'rgba(11,11,12,0.35)', 'rgba(11,11,12,0.92)']} locations={[0, 0.4, 0.78]} style={StyleSheet.absoluteFill} />
      {/* brilho laranja de fundo */}
      <LinearGradient
        colors={['rgba(255,106,19,0.38)', 'rgba(255,106,19,0.06)', 'transparent']}
        start={{ x: 0.9, y: 0 }}
        end={{ x: 0.2, y: 0.75 }}
        style={StyleSheet.absoluteFill}
      />
      
      <Animated.View style={{ ...centered(READING_MAX), flex: 1, opacity: fade, transform: [{ translateY: rise }], paddingTop: insets.top + spacing.huge, paddingHorizontal: spacing.xxl }}>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <View style={{ alignItems: 'center' }}>
            <Emblem width={210} />
            <Text style={{ marginTop: spacing.md, fontSize: 12, letterSpacing: 3, fontWeight: '600', color: colors.textOnDarkSecondary }}>
              BELEZA QUE TRANSFORMA
            </Text>
          </View>
          <View style={{ marginTop: spacing.huge, alignItems: 'center', gap: 4 }}>
            {PILLARS.map((p, i) => (
              <Text key={p} variant="title3" weight="500" color={i % 2 ? colors.textOnDarkSecondary : colors.white}>
                {p}
              </Text>
            ))}
          </View>
        </View>

        <View style={{ gap: spacing.md, paddingBottom: insets.bottom + spacing.xl }}>
          <Button title="Criar conta" onPress={() => router.push({ pathname: '/auth', params: { mode: 'signup' } })} />
          <Button title="Entrar" variant="outlineLight" onPress={() => router.push({ pathname: '/auth', params: { mode: 'login' } })} />
          <Text variant="caption" color={colors.textOnDarkSecondary} align="center" style={{ marginTop: spacing.sm }}>
            Uma iniciativa da Associação Tesourinha
          </Text>
        </View>
      </Animated.View>
    </View>
  );
}
