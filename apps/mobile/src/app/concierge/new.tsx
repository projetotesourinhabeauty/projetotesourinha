import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Button, Chip, Field, Text } from '@/components/ui';
import { maskDate, parseBrDate } from '@/data/pets';
import { CONCIERGE_KINDS, openRequest, type ConciergeKind } from '@/data/prive';
import { haptic } from '@/lib/haptics';
import { colors, spacing } from '@/theme';

/** Novo pedido ao concierge. Com ?booking=<id>, é o acionamento da Garantia Privé daquele atendimento. */
export default function NewRequest() {
  const { booking } = useLocalSearchParams<{ booking?: string }>();
  const [kind, setKind] = useState<ConciergeKind>(booking ? 'garantia' : 'noiva');
  const [date, setDate] = useState('');
  const [area, setArea] = useState('');
  const [details, setDetails] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const send = async () => {
    const wantedOn = date ? parseBrDate(date) : undefined;
    if (wantedOn === null) return setError('Confira a data (dia/mês/ano).');
    setSaving(true);
    setError('');
    try {
      const id = await openRequest({ kind, details, wantedOn, area: area.trim() || undefined, bookingId: booking });
      haptic.success();
      router.replace({ pathname: '/concierge/[id]', params: { id } });
    } catch (e) {
      haptic.warning();
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title={booking ? 'Garantia Privé' : 'Novo pedido'} subtitle={booking ? 'Conte o que não saiu como esperava' : 'A equipe responde por aqui'} />
      <Sheet contentStyle={{ gap: spacing.lg }}>
        {!booking && (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {CONCIERGE_KINDS.map((k) => <Chip key={k.id} label={k.label} active={k.id === kind} onPress={() => setKind(k.id)} />)}
            </View>
            <Field label="Data (opcional)" value={date} onChangeText={(t) => setDate(maskDate(t))} placeholder="dd/mm/aaaa" keyboardType="number-pad" />
            <Field label="Bairro ou hotel (opcional)" value={area} onChangeText={setArea} maxLength={120} />
          </>
        )}
        <Field label={booking ? 'O que aconteceu' : 'O que você precisa'} value={details} onChangeText={setDetails} placeholder={booking ? undefined : 'Quantas pessoas, serviços, horário e preferências'} multiline maxLength={2000} />
        {!!error && <Text variant="footnote" color={colors.danger}>{error}</Text>}
        <Button title="Enviar" icon="paper-plane" loading={saving} disabled={details.trim().length < 5} onPress={() => void send()} />
      </Sheet>
    </Screen>
  );
}
