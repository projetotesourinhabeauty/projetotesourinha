import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Segmented, Toggle } from '@/components/pro';
import { BottomBar, Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Button, EmptyState, Field, ListGroup, ListRow, Text } from '@/components/ui';
import { BEHAVIORS, loadReports, savePetReport, signedUrls, uploadPrivate, type PetReport } from '@/data/pets';
import { haptic } from '@/lib/haptics';
import { usePro } from '@/store/pro-store';
import { colors, radius, spacing } from '@/theme';

const MAX = 6;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** path: já enviada; asset: escolhida agora, enviada ao salvar. */
type Photo = { uri: string; path?: string; mime?: string };

export default function PetReportForm() {
  const { id, pet: petId } = useLocalSearchParams<{ id: string; pet: string }>();
  const { appointments } = usePro();
  const pet = appointments.find((a) => a.id === id)?.pets?.find((p) => p.petId === petId);
  const [form, setForm] = useState<Pick<PetReport, 'skin' | 'fleas' | 'knots' | 'behavior'> & { notes: string } | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<NonNullable<typeof form>>) => setForm((f) => f && { ...f, ...patch });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const old = (await loadReports({ bookingId: id })).find((r) => r.petId === petId);
      const urls = await signedUrls(old?.photos ?? []);
      if (cancelled) return;
      setPhotos((old?.photos ?? []).map((path, i) => ({ path, uri: urls[i] ?? '' })));
      setForm({ skin: old?.skin ?? 'normal', fleas: old?.fleas ?? false, knots: old?.knots ?? false, behavior: old?.behavior ?? 'tranquilo', notes: old?.notes ?? '' });
    })().catch((e) => !cancelled && setError(message(e)));
    return () => { cancelled = true; };
  }, [id, petId]);

  const add = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: MAX - photos.length, quality: 0.6 });
    if (!res.canceled) setPhotos((cur) => [...cur, ...res.assets.map((a) => ({ uri: a.uri, mime: a.mimeType }))].slice(0, MAX));
  };
  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError('');
    try {
      const paths = await Promise.all(photos.map((p) => p.path ?? uploadPrivate(p.uri, p.mime)));
      await savePetReport({ bookingId: id, petId, ...form, photos: paths });
      haptic.success();
      router.back();
    } catch (e) {
      haptic.warning();
      setError(message(e));
      setSaving(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title={pet ? `Boletim: ${pet.name}` : 'Boletim'} subtitle="O tutor recebe no app" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Sheet contentStyle={{ gap: spacing.xxl, paddingBottom: 200 }}>
          {!form ? (
            error ? <EmptyState icon="cloud-offline-outline" title="Não foi possível carregar" text={error} /> : <ActivityIndicator color={colors.brand} />
          ) : (
            <>
              <View style={{ gap: spacing.sm }}>
                <Text variant="headline">Fotos de antes e depois</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                  {photos.map((p, i) => (
                    <View key={p.path ?? p.uri} style={{ width: 96, height: 96 }}>
                      <Image source={{ uri: p.uri }} style={{ flex: 1, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted }} contentFit="cover" />
                      <Pressable onPress={() => setPhotos((cur) => cur.filter((_, j) => j !== i))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Tirar foto ${i + 1}`} style={{ position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name="close" size={14} color={colors.white} />
                      </Pressable>
                    </View>
                  ))}
                  {photos.length < MAX && (
                    <Pressable onPress={() => void add()} accessibilityRole="button" accessibilityLabel="Adicionar fotos" style={{ width: 96, height: 96, borderRadius: radius.lg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="camera-outline" size={24} color={colors.brand} />
                    </Pressable>
                  )}
                </View>
              </View>
              <ListGroup title="O que você encontrou">
                <ListRow icon="alert-circle-outline" title="Pele merece atenção" subtitle="Vermelhidão, ferida ou caroço" right={<Toggle value={form.skin === 'atencao'} label="Pele merece atenção" onChange={(v) => set({ skin: v ? 'atencao' : 'normal' })} />} />
                <ListRow icon="paw-outline" title="Pulgas ou carrapatos" right={<Toggle value={form.fleas} label="Pulgas ou carrapatos" onChange={(fleas) => set({ fleas })} />} />
                <ListRow icon="cut-outline" title="Nós no pelo" right={<Toggle value={form.knots} label="Nós no pelo" onChange={(knots) => set({ knots })} />} />
              </ListGroup>
              <View style={{ gap: spacing.sm }}>
                <Text variant="headline">Comportamento</Text>
                <Segmented options={BEHAVIORS.map((b) => [b.id, b.label] as const)} value={form.behavior} onChange={(behavior) => set({ behavior })} />
              </View>
              <Field label="Recado para o tutor (opcional)" value={form.notes} onChangeText={(notes) => set({ notes })} multiline maxLength={1000} />
            </>
          )}
        </Sheet>
      </KeyboardAvoidingView>
      {form && (
        <BottomBar>
          {!!error && <Text variant="footnote" color={colors.danger} style={{ marginBottom: spacing.sm }}>{error}</Text>}
          <Button title="Enviar boletim" icon="paper-plane" loading={saving} onPress={() => void save()} />
        </BottomBar>
      )}
    </Screen>
  );
}
