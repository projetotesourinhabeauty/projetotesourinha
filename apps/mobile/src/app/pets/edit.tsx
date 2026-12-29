import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';

import { BottomBar, Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Avatar, Button, Chip, Field, Text } from '@/components/ui';
import { COATS, getPet, maskDate, parseBrDate, savePet, SIZES, SPECIES, TEMPERAMENTS, toBrDate, uploadPetPhoto, type Pet } from '@/data/pets';
import { haptic } from '@/lib/haptics';
import { colors, spacing } from '@/theme';

type Draft = Omit<Pet, 'id' | 'vaccines' | 'birthDate' | 'weightKg'> & { birth: string; weight: string };
const EMPTY: Draft = { name: '', species: 'cao', size: 'P', coat: 'curta', temperament: 'docil', birth: '', weight: '' };
const BATHS = [undefined, 15, 30, 45] as const;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Cria ou edita a ficha. Com ?voltar=1 (vindo da reserva), volta para a tela anterior ao salvar. */
export default function EditPet() {
  const { id, voltar } = useLocalSearchParams<{ id?: string; voltar?: string }>();
  const [d, setD] = useState<Draft | null>(id ? null : EMPTY);
  const [busy, setBusy] = useState<'photo' | 'save' | null>(null);
  const [error, setError] = useState('');
  const set = (patch: Partial<Draft>) => setD((cur) => (cur ? { ...cur, ...patch } : cur));

  useEffect(() => {
    if (!id) return;
    getPet(id).then(
      (p) => (p ? setD({ ...p, birth: toBrDate(p.birthDate), weight: p.weightKg ? String(p.weightKg).replace('.', ',') : '' }) : setError('Pet não encontrado.')),
      (e) => setError(message(e)),
    );
  }, [id]);

  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    const asset = res.canceled ? undefined : res.assets[0];
    if (!asset) return;
    setBusy('photo');
    setError('');
    try {
      set({ photoUrl: await uploadPetPhoto(asset.uri, asset.mimeType) });
    } catch (e) {
      setError(`Não foi possível enviar a foto: ${message(e)}`);
    }
    setBusy(null);
  };

  const save = async () => {
    if (!d) return;
    const birthDate = d.birth ? parseBrDate(d.birth) : undefined;
    if (birthDate === null || (birthDate && birthDate > new Date().toISOString().slice(0, 10))) return setError('Confira a data de nascimento (dia/mês/ano).');
    const weightKg = d.weight ? Number(d.weight.replace(',', '.')) : undefined;
    if (weightKg !== undefined && !(weightKg > 0 && weightKg < 150)) return setError('Confira o peso.');
    setBusy('save');
    setError('');
    try {
      const saved = await savePet({ ...d, birthDate, weightKg }, id);
      haptic.success();
      if (id || voltar === '1') router.back();
      else router.replace({ pathname: '/pets/[id]', params: { id: saved } });
    } catch (e) {
      haptic.warning();
      setError(message(e));
      setBusy(null);
    }
  };

  return (
    <Screen>
      <ScreenHeader title={id ? 'Editar ficha' : 'Novo pet'} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Sheet contentStyle={{ gap: spacing.lg, paddingBottom: 200 }}>
          {!d ? (
            !error && <ActivityIndicator color={colors.brand} />
          ) : (
            <>
              <Pressable onPress={() => void pickPhoto()} accessibilityRole="button" accessibilityLabel="Escolher foto" style={{ alignSelf: 'center', alignItems: 'center', gap: spacing.sm }}>
                {busy === 'photo' ? <ActivityIndicator color={colors.brand} style={{ width: 96, height: 96 }} /> : <Avatar name={d.name || 'Pet'} uri={d.photoUrl} size={96} />}
                <Text variant="footnote" weight="600" color={colors.brand}>{d.photoUrl ? 'Trocar foto' : 'Adicionar foto'}</Text>
              </Pressable>
              <Field label="Nome" value={d.name} onChangeText={(name) => set({ name })} maxLength={40} />
              <Choice label="Espécie" options={SPECIES} value={d.species} onChange={(species) => set({ species })} />
              <Field label="Raça (opcional)" value={d.breed ?? ''} onChangeText={(breed) => set({ breed })} placeholder="Ex.: Shih tzu, sem raça definida" maxLength={60} />
              <Choice label="Porte" options={SIZES.map((s) => ({ id: s.id, label: `${s.label} · ${s.hint}` }))} value={d.size} onChange={(size) => set({ size })} />
              <Choice label="Pelagem" options={COATS} value={d.coat} onChange={(coat) => set({ coat })} />
              <Choice label="Temperamento" options={TEMPERAMENTS} value={d.temperament} onChange={(temperament) => set({ temperament })} />
              <Field label="Alergias (opcional)" value={d.allergies ?? ''} onChangeText={(allergies) => set({ allergies })} placeholder="Ex.: perfume, shampoo com cloro" maxLength={300} />
              <Field label="Saúde e observações (opcional)" value={d.notes ?? ''} onChangeText={(notes) => set({ notes })} placeholder="Remédios, cirurgias, medo de secador" multiline maxLength={500} />
              <View style={{ flexDirection: 'row', gap: spacing.md }}>
                <View style={{ flex: 1 }}><Field label="Nascimento" value={d.birth} onChangeText={(t) => set({ birth: maskDate(t) })} placeholder="dd/mm/aaaa" keyboardType="number-pad" /></View>
                <View style={{ flex: 1 }}><Field label="Peso (kg)" value={d.weight} onChangeText={(weight) => set({ weight })} placeholder="8,5" keyboardType="decimal-pad" maxLength={5} /></View>
              </View>
              <Field label="Veterinário (opcional)" value={d.vetName ?? ''} onChangeText={(vetName) => set({ vetName })} maxLength={80} />
              <Field label="Telefone do veterinário (opcional)" value={d.vetPhone ?? ''} onChangeText={(vetPhone) => set({ vetPhone })} keyboardType="phone-pad" maxLength={20} />
              <Choice label="Lembrar do banho" options={BATHS.map((n) => ({ id: n, label: n ? `A cada ${n} dias` : 'Não lembrar' }))} value={d.bathEveryDays as (typeof BATHS)[number]} onChange={(bathEveryDays) => set({ bathEveryDays })} />
            </>
          )}
          {!!error && <Text variant="footnote" color={colors.danger}>{error}</Text>}
        </Sheet>
      </KeyboardAvoidingView>
      <BottomBar>
        <Button title="Salvar ficha" icon="checkmark" loading={busy === 'save'} disabled={!d?.name.trim() || busy === 'photo'} onPress={() => void save()} />
      </BottomBar>
    </Screen>
  );
}

function Choice<T>({ label, options, value, onChange }: { label: string; options: readonly { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={{ gap: spacing.sm }}>
      <Text variant="footnote" color={colors.textSecondary} weight="600" style={{ marginLeft: 4 }}>{label.toUpperCase()}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {options.map((o) => <Chip key={String(o.id)} label={o.label} active={o.id === value} onPress={() => onChange(o.id)} />)}
      </View>
    </View>
  );
}
