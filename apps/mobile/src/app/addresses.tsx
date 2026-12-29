import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { CepField } from '@/components/cep-field';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Button, Card, Chip, EmptyState, Field, Text } from '@/components/ui';
import type { CepInfo } from '@/data/cep';
import { addressLine, deleteAddress, listAddresses, saveAddress, type Address } from '@/data/home-service';
import { confirm, notify } from '@/lib/confirm';
import { haptic } from '@/lib/haptics';
import { colors, spacing } from '@/theme';

const LABELS = ['Casa', 'Trabalho', 'Outro'];
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Endereços para atendimento a domicílio. Com ?novo=1 (vindo da reserva), abre o formulário e volta ao salvar. */
export default function Addresses() {
  const { novo } = useLocalSearchParams<{ novo?: string }>();
  const [list, setList] = useState<Address[] | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(novo === '1');

  const load = useCallback(async () => {
    try {
      setList(await listAddresses());
      setError('');
    } catch (e) {
      setError(message(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const remove = (a: Address) =>
    confirm('Apagar endereço?', 'Atendimentos já marcados neste endereço continuam valendo.', 'Apagar', () => {
      void deleteAddress(a.id).then(load, (e) => notify('Não foi possível apagar', message(e)));
    });

  return (
    <Screen>
      <ScreenHeader title="Meus endereços" subtitle="Para atendimento a domicílio" />
      <Sheet contentStyle={{ gap: spacing.lg }}>
        {adding ? (
          <AddressForm
            onCancel={() => (novo === '1' ? router.back() : setAdding(false))}
            onSaved={() => {
              if (novo === '1') return router.back();
              setAdding(false);
              void load();
            }}
          />
        ) : error ? (
          <EmptyState icon="cloud-offline-outline" title="Não foi possível carregar" text={error} action="Tentar de novo" onAction={() => void load()} />
        ) : !list ? (
          <ActivityIndicator color={colors.brand} />
        ) : list.length === 0 ? (
          <EmptyState icon="home-outline" title="Nenhum endereço salvo" text="Cadastre onde você quer ser atendido." action="Adicionar endereço" onAction={() => setAdding(true)} />
        ) : (
          <>
            {list.map((a) => (
              <Card key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <Icon name="home-outline" size={22} color={colors.brand} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="headline">{a.label}</Text>
                  <Text variant="footnote" color={colors.textSecondary}>{addressLine(a)}</Text>
                  {!!a.reference && <Text variant="footnote" color={colors.textSecondary}>{a.reference}</Text>}
                </View>
                <Pressable onPress={() => remove(a)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Apagar ${a.label}`}>
                  <Icon name="trash-outline" size={20} color={colors.textTertiary} />
                </Pressable>
              </Card>
            ))}
            <Button title="Adicionar endereço" icon="add" variant="outline" onPress={() => setAdding(true)} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}

function AddressForm({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const [label, setLabel] = useState(LABELS[0]!);
  const [cep, setCep] = useState<CepInfo | null>(null);
  const [street, setStreet] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [number, setNumber] = useState('');
  const [complement, setComplement] = useState('');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!cep) return;
    setSaving(true);
    setError('');
    try {
      await saveAddress({ label, cep: cep.cep, street, number, complement, neighborhood, reference });
      haptic.success();
      onSaved();
    } catch (e) {
      haptic.warning();
      setError(message(e));
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        {LABELS.map((l) => <Chip key={l} label={l} active={l === label} onPress={() => setLabel(l)} />)}
      </View>
      <CepField onFound={(c) => { setCep(c); setStreet(c?.street ?? ''); setNeighborhood(c?.neighborhood ?? ''); }} />
      {cep && (
        <>
          <Text variant="footnote" color={colors.textSecondary} style={{ marginLeft: 4 }}>{cep.city}/{cep.state}</Text>
          <Field label="Rua" value={street} onChangeText={setStreet} editable={!cep.street} />
          <Field label="Número" value={number} onChangeText={setNumber} placeholder="123 ou s/n" maxLength={20} />
          <Field label="Complemento (opcional)" value={complement} onChangeText={setComplement} placeholder="Apto, bloco" maxLength={200} />
          <Field label="Bairro" value={neighborhood} onChangeText={setNeighborhood} editable={!cep.neighborhood} />
          <Field label="Referência (opcional)" value={reference} onChangeText={setReference} placeholder="Ex.: portão azul, interfone 12" maxLength={200} />
        </>
      )}
      {!!error && <Text variant="footnote" color={colors.danger}>{error}</Text>}
      <Button title="Salvar endereço" icon="checkmark" loading={saving} disabled={!cep || !street.trim() || !number.trim()} onPress={() => void save()} />
      <Button title="Cancelar" variant="ghost" onPress={onCancel} />
    </View>
  );
}
