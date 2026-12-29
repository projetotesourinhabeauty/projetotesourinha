import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { PressableScale, Text } from '@/components/ui';
import { appConfig, type AreaStatus } from '@/data/app-config';
import { heroPhotos } from '@/data/imagery';
import { colors, radius, shadow, spacing } from '@/theme';

/** Atalhos do Pet Show e do Privé na tela inicial. Área desligada nos Ajustes não aparece. */
export function AreaCards() {
  const { petArea, priveArea } = appConfig;
  if (petArea === 'desligada' && priveArea === 'desligada') return null;
  return (
    <View style={{ flexDirection: 'row', gap: spacing.md }}>
      {petArea !== 'desligada' && <Area status={petArea} title="Pet Show" text="Banho, tosa e spa" icon="paw" photo={heroPhotos.pet(500, 460)} href="/pet" />}
      {priveArea !== 'desligada' && <Area status={priveArea} title="Privé" text="Para poucos, com sigilo" icon="diamond-outline" photo={heroPhotos.prive(500, 460)} href="/prive" gold />}
    </View>
  );
}

function Area({ status, title, text, icon, photo, href, gold }: { status: AreaStatus; title: string; text: string; icon: 'paw' | 'diamond-outline'; photo: string; href: '/pet' | '/prive'; gold?: boolean }) {
  const accent = gold ? colors.gold : colors.white;
  return (
    <PressableScale
      onPress={() => router.push(href)}
      accessibilityRole="button"
      style={{ flex: 1, height: 168, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.black, justifyContent: 'flex-end', ...shadow.card }}>
      <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
      <LinearGradient colors={gold ? ['rgba(11,11,12,0.35)', 'rgba(11,11,12,0.94)'] : ['rgba(11,11,12,0)', 'rgba(11,11,12,0.82)']} style={StyleSheet.absoluteFill} />
      <View style={{ padding: spacing.lg, gap: 2 }}>
        <Icon name={icon} size={20} color={accent} />
        <Text variant="title3" weight="700" color={accent}>{title}</Text>
        <Text variant="footnote" color="rgba(255,255,255,0.82)">{status === 'em_breve' ? 'Em breve' : text}</Text>
      </View>
    </PressableScale>
  );
}
