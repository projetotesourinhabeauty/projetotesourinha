import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Card, EmptyState, Text } from '@/components/ui';
import { BEHAVIORS, loadReports, signedUrls, type PetReport } from '@/data/pets';
import { colors, radius, spacing } from '@/theme';

/** Boletins de um atendimento (um por pet), com as fotos abertas por link temporário. */
export function BookingReports({ bookingId }: { bookingId: string }) {
  const [list, setList] = useState<(PetReport & { urls: string[] })[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    loadReports({ bookingId })
      .then((reports) => Promise.all(reports.map(async (r) => ({ ...r, urls: await signedUrls(r.photos) }))))
      .then((r) => !cancelled && setList(r), (e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => { cancelled = true; };
  }, [bookingId]);

  if (error) return <EmptyState icon="cloud-offline-outline" title="Não foi possível carregar" text={error} />;
  if (!list) return <ActivityIndicator color={colors.brand} />;
  if (!list.length) return <EmptyState icon="paw-outline" title="Boletim ainda não enviado" text="O profissional envia o boletim com fotos no fim do atendimento." />;
  return list.map((r) => (
    <Card key={r.petId} style={{ gap: spacing.md }}>
      <Text variant="title3" weight="700">{r.petName}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {r.urls.map((u, i) => (
          <Pressable key={r.photos[i]} onPress={() => void Linking.openURL(u)} accessibilityRole="imagebutton" accessibilityLabel={`Abrir foto ${i + 1}`} style={{ width: '48%', aspectRatio: 1 }}>
            <Image source={{ uri: u }} style={{ flex: 1, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} />
          </Pressable>
        ))}
      </View>
      <Line ok={r.skin === 'normal'} text={r.skin === 'normal' ? 'Pele sem alterações' : 'Pele merece atenção: vale uma consulta ao veterinário'} />
      <Line ok={!r.fleas} text={r.fleas ? 'Pulgas ou carrapatos encontrados' : 'Sem pulgas ou carrapatos'} />
      <Line ok={!r.knots} text={r.knots ? 'Tinha nós no pelo' : 'Pelo sem nós'} />
      <Line ok={r.behavior !== 'dificil'} text={`Comportamento: ${BEHAVIORS.find((b) => b.id === r.behavior)?.label.toLowerCase()}`} />
      {!!r.notes && <Text variant="subhead" color={colors.textSecondary}>“{r.notes}”</Text>}
    </Card>
  ));
}

const Line = ({ ok, text }: { ok: boolean; text: string }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
    <Icon name={ok ? 'checkmark-circle' : 'alert-circle'} size={18} color={ok ? colors.success : colors.brand} />
    <Text variant="subhead" style={{ flex: 1 }}>{text}</Text>
  </View>
);
