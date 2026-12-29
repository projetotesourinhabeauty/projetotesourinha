import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Avatar, Badge, Button, Card, Chip, EmptyState, Field, ListGroup, ListRow, SectionHeader, Text } from '@/components/ui';
import { findProfessional, findService } from '@/data/catalog';
import {
  addVaccine, deletePet, deleteVaccine, getPet, loadReports, maskDate, parseBrDate, petAge, petSummary, signedUrls, TEMPERAMENTS, toBrDate, uploadPrivate, VACCINES, vaccineLabel,
  type Pet, type PetReport, type PetVaccine, type VaccineKind,
} from '@/data/pets';
import { confirm, notify } from '@/lib/confirm';
import { formatDayShort, toDayKey } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors, radius, spacing } from '@/theme';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function PetDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [pet, setPet] = useState<Pet | null>(null);
  const [reports, setReports] = useState<PetReport[]>([]);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, list] = await Promise.all([getPet(id), loadReports({ petId: id })]);
      if (!p) return setError('Pet não encontrado.');
      setPet(p);
      setReports(list);
      setError('');
      const withPhoto = list.filter((r) => r.photos[0]);
      const urls = await signedUrls(withPhoto.map((r) => r.photos[0]!));
      setCovers(Object.fromEntries(withPhoto.map((r, i) => [r.bookingId, urls[i]!])));
    } catch (e) {
      setError(message(e));
    }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const openPhoto = async (path: string) => {
    try {
      const [url] = await signedUrls([path]);
      if (url) await Linking.openURL(url);
    } catch (e) {
      notify('Não foi possível abrir a foto', message(e));
    }
  };
  const removePet = () =>
    confirm(`Apagar a ficha de ${pet?.name}?`, 'Vacinas e lembretes somem. Atendimentos já marcados continuam valendo.', 'Apagar', () => {
      void deletePet(id).then(() => router.back(), (e) => notify('Não foi possível apagar', message(e)));
    });
  const removeVaccine = (v: PetVaccine) =>
    confirm('Apagar esta vacina?', vaccineLabel(v), 'Apagar', () => {
      void deleteVaccine(v).then(load, (e) => notify('Não foi possível apagar', message(e)));
    });
  const today = toDayKey(new Date());

  return (
    <Screen>
      <ScreenHeader title={pet?.name ?? 'Pet'} subtitle={pet ? petSummary(pet) : undefined} />
      <Sheet contentStyle={{ gap: spacing.xxl }}>
        {error ? (
          <EmptyState icon="cloud-offline-outline" title="Não foi possível carregar" text={error} action="Tentar de novo" onAction={() => void load()} />
        ) : !pet ? (
          <ActivityIndicator color={colors.brand} />
        ) : (
          <>
            <Card style={{ alignItems: 'center', gap: spacing.md }}>
              <Avatar name={pet.name} uri={pet.photoUrl} size={96} />
              <Text variant="subhead" color={colors.textSecondary} align="center">
                {[petAge(pet.birthDate), pet.weightKg && `${String(pet.weightKg).replace('.', ',')} kg`, TEMPERAMENTS.find((t) => t.id === pet.temperament)?.label].filter(Boolean).join(' · ')}
              </Text>
              {!!pet.allergies && <Badge label={`ALERGIA: ${pet.allergies.toUpperCase()}`} tone="danger" />}
              {!!pet.notes && <Text variant="footnote" color={colors.textSecondary} align="center">{pet.notes}</Text>}
              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button title="Editar ficha" icon="create-outline" size="sm" variant="outline" full={false} onPress={() => router.push({ pathname: '/pets/edit', params: { id } })} />
                <Button title="Agendar" icon="calendar-outline" size="sm" full={false} onPress={() => router.push('/pet')} />
              </View>
            </Card>

            <View style={{ gap: spacing.md }}>
              <SectionHeader title="Vacinas" style={{ marginBottom: 0 }} />
              {pet.vaccines.length > 0 && (
                <ListGroup>
                  {pet.vaccines.map((v) => (
                    <ListRow
                      key={v.id}
                      icon="shield-checkmark-outline"
                      title={vaccineLabel(v)}
                      subtitle={v.expiresOn < today ? `Venceu em ${toBrDate(v.expiresOn)}` : `Válida até ${toBrDate(v.expiresOn)}`}
                      right={
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                          {v.expiresOn < today && <Badge label="VENCIDA" tone="danger" />}
                          {v.photoPath && (
                            <Pressable onPress={() => void openPhoto(v.photoPath!)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Ver a carteira">
                              <Icon name="eye-outline" size={20} color={colors.brand} />
                            </Pressable>
                          )}
                          <Pressable onPress={() => removeVaccine(v)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Apagar ${vaccineLabel(v)}`}>
                            <Icon name="trash-outline" size={18} color={colors.textTertiary} />
                          </Pressable>
                        </View>
                      }
                    />
                  ))}
                </ListGroup>
              )}
              {adding ? (
                <VaccineForm petId={id} onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); void load(); }} />
              ) : (
                <Button title="Adicionar vacina" icon="add" variant="outline" size="md" onPress={() => setAdding(true)} />
              )}
              <Text variant="footnote" color={colors.textSecondary}>Só o profissional do atendimento marcado vê as vacinas. Avisamos antes de vencer.</Text>
            </View>

            <View style={{ gap: spacing.md }}>
              <SectionHeader title="Histórico" style={{ marginBottom: 0 }} />
              {reports.length === 0 && <Text variant="subhead" color={colors.textSecondary}>Depois de cada atendimento, o boletim com fotos aparece aqui.</Text>}
              {reports.map((r) => (
                <Pressable key={r.bookingId} onPress={() => router.push({ pathname: '/pet-report/[id]', params: { id: r.bookingId } })} accessibilityRole="button">
                  <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                    <Image source={{ uri: covers[r.bookingId] }} style={{ width: 60, height: 60, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" />
                    <View style={{ flex: 1 }}>
                      <Text variant="headline">{findService(r.serviceId)?.name ?? 'Atendimento'}</Text>
                      <Text variant="footnote" color={colors.textSecondary}>{[r.startsAt && formatDayShort(r.startsAt), findProfessional(r.professionalId)?.name].filter(Boolean).join(' · ')}</Text>
                    </View>
                    <Icon name="chevron-forward" size={16} color={colors.textTertiary} />
                  </Card>
                </Pressable>
              ))}
            </View>

            <ListGroup>
              <ListRow icon="trash-outline" title="Apagar ficha" destructive onPress={removePet} />
            </ListGroup>
          </>
        )}
      </Sheet>
    </Screen>
  );
}

function VaccineForm({ petId, onSaved, onCancel }: { petId: string; onSaved: () => void; onCancel: () => void }) {
  const [kind, setKind] = useState<VaccineKind>('raiva');
  const [name, setName] = useState('');
  const [expires, setExpires] = useState('');
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
    if (!res.canceled && res.assets[0]) setPhoto(res.assets[0]);
  };
  const save = async () => {
    const expiresOn = parseBrDate(expires);
    if (!expiresOn) return setError('Confira a data de validade (dia/mês/ano).');
    setSaving(true);
    setError('');
    try {
      const photoPath = photo ? await uploadPrivate(photo.uri, photo.mimeType) : undefined;
      await addVaccine(petId, { kind, name: kind === 'outra' ? name : undefined, expiresOn, photoPath });
      haptic.success();
      onSaved();
    } catch (e) {
      haptic.warning();
      setError(message(e));
      setSaving(false);
    }
  };

  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {VACCINES.map((v) => <Chip key={v.id} label={v.label} active={v.id === kind} onPress={() => setKind(v.id)} />)}
      </View>
      {kind === 'outra' && <Field label="Qual vacina" value={name} onChangeText={setName} maxLength={60} />}
      <Field label="Válida até" value={expires} onChangeText={(t) => setExpires(maskDate(t))} placeholder="dd/mm/aaaa" keyboardType="number-pad" />
      <Button title={photo ? 'Foto da carteira escolhida' : 'Foto da carteira (opcional)'} icon={photo ? 'checkmark' : 'camera-outline'} size="md" variant="outline" onPress={() => void pick()} />
      {!!error && <Text variant="footnote" color={colors.danger}>{error}</Text>}
      <Button title="Salvar vacina" size="md" loading={saving} disabled={expires.length !== 10 || (kind === 'outra' && !name.trim())} onPress={() => void save()} />
      <Button title="Cancelar" size="md" variant="ghost" onPress={onCancel} />
    </Card>
  );
}
