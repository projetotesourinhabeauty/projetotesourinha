import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { CepField } from '@/components/cep-field';
import { Segmented, Stepper, Toggle } from '@/components/pro';
import { BottomBar, Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Button, Card, EmptyState, Field, ListGroup, ListRow, Text } from '@/components/ui';
import { formatDuration, formatPrice } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { getCommissionOnTravel, getHomeService, saveHomeService, type HomeServiceSettings } from '@/pro/home-service';
import { usePro } from '@/store/pro-store';
import { colors, spacing } from '@/theme';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Atendimento a domicílio: ponto de partida, raio, taxa de deslocamento e tempo de trajeto. */
export default function HomeService() {
  const { services, remote } = usePro();
  const [form, setForm] = useState<HomeServiceSettings | null>(null);
  const [fee, setFee] = useState('');
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [onTravel, setOnTravel] = useState<boolean | null>(null);
  const atHome = services.filter((s) => s.place === 'domicilio' || s.place === 'ambos').length;

  const load = useCallback(() => {
    setLoadError('');
    void getCommissionOnTravel().then(setOnTravel);
    getHomeService().then(
      (s) => { setForm(s); setFee(s.fee ? String(s.fee).replace('.', ',') : ''); },
      (e) => setLoadError(message(e)),
    );
  }, []);
  useEffect(load, [load]);

  const set = (patch: Partial<HomeServiceSettings>) => setForm((f) => f && { ...f, ...patch });
  const feeNum = Number(fee.replace(',', '.')) || 0;

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError('');
    try {
      await saveHomeService({ ...form, fee: feeNum });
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
      <ScreenHeader title="Atendimento a domicílio" subtitle="Atenda na casa do cliente" />
      <Sheet contentStyle={{ gap: spacing.xxl, paddingBottom: 200 }}>
        {loadError ? (
          <EmptyState icon="cloud-offline-outline" title="Não foi possível carregar" text={loadError} action="Tentar de novo" onAction={load} />
        ) : !form ? (
          <ActivityIndicator color={colors.brand} />
        ) : (
          <>
            <ListGroup footer={form.enabled ? undefined : 'Desligado, ninguém marca a domicílio. Atendimentos já marcados continuam valendo.'}>
              <ListRow icon="home-outline" title="Atender a domicílio" right={<Toggle value={form.enabled} label="Atender a domicílio" onChange={(enabled) => set({ enabled })} />} />
            </ListGroup>

            {form.enabled && (
              <>
                <View style={{ gap: spacing.sm }}>
                  <CepField label="CEP de onde você sai" initial={form.cep} onFound={(c) => set({ cep: c?.cep ?? '', area: c ? [c.neighborhood, c.city].filter(Boolean).join(', ') : '' })} />
                  <Text variant="footnote" color={colors.textSecondary} style={{ marginLeft: 4 }}>
                    {form.area ? `${form.area}. ` : ''}Só você vê este CEP. O cliente vê apenas a distância aproximada.
                  </Text>
                </View>

                <Card style={{ alignItems: 'center', gap: spacing.sm }}>
                  <Stepper label="Raio de atendimento" value={`${form.radiusKm} km`} onMinus={() => set({ radiusKm: Math.max(1, form.radiusKm - (form.radiusKm > 20 ? 5 : 1)) })} onPlus={() => set({ radiusKm: Math.min(100, form.radiusKm + (form.radiusKm >= 20 ? 5 : 1)) })} />
                  <Text variant="caption" color={colors.textSecondary} align="center">Em linha reta entre os CEPs. O caminho pela rua costuma ser maior.</Text>
                </Card>

                <View style={{ gap: spacing.md }}>
                  <Text variant="headline">Taxa de deslocamento</Text>
                  <Segmented options={[['fixa', 'Valor fixo'], ['km', 'Por km']] as const} value={form.feeMode} onChange={(feeMode) => set({ feeMode })} />
                  <Field label={form.feeMode === 'km' ? 'Valor por km (R$)' : 'Valor fixo (R$)'} icon="cash-outline" placeholder="0" value={fee} onChangeText={(t) => setFee(t.replace(/[^\d,.]/g, ''))} keyboardType="decimal-pad" />
                  <Text variant="footnote" color={colors.textSecondary} style={{ marginLeft: 4 }}>
                    {feeNum === 0
                      ? 'Sem taxa: o cliente paga só o serviço.'
                      : form.feeMode === 'km'
                        ? `Exemplo: a 5 km, o cliente paga ${formatPrice(feeNum * 5)} a mais.`
                        : `O cliente paga ${formatPrice(feeNum)} a mais, em qualquer distância dentro do raio.`}
                    {feeNum > 0 && onTravel !== null && (onTravel ? ' A comissão Tesourinha também vale sobre esta taxa.' : ' Esta taxa fica com você, sem comissão Tesourinha.')}
                  </Text>
                </View>

                <Card style={{ alignItems: 'center', gap: spacing.sm }}>
                  <Stepper label="Tempo de trajeto" value={formatDuration(form.travelMin)} onMinus={() => set({ travelMin: Math.max(0, form.travelMin - 15) })} onPlus={() => set({ travelMin: Math.min(180, form.travelMin + 15) })} />
                  <Text variant="caption" color={colors.textSecondary} align="center">A agenda bloqueia esse tempo antes e depois de cada atendimento a domicílio.</Text>
                </Card>

                <ListGroup title="Serviços a domicílio" footer={atHome ? undefined : 'Escolha em cada serviço se ele é feito no local, a domicílio ou nos dois. Sem isso, o cliente não consegue marcar.'}>
                  <ListRow icon="cut-outline" title={atHome ? `${atHome} serviço${atHome > 1 ? 's' : ''} a domicílio` : 'Nenhum serviço a domicílio'} onPress={() => router.push('/(tabs)/services')} />
                </ListGroup>
              </>
            )}
          </>
        )}
      </Sheet>
      {form && (
        <BottomBar>
          {!!error && <Text variant="footnote" color={colors.danger} style={{ marginBottom: spacing.sm }}>{error}</Text>}
          {!remote && <Text variant="footnote" color={colors.textSecondary} align="center" style={{ marginBottom: spacing.sm }}>Disponível só na versão conectada ao servidor.</Text>}
          <Button title="Salvar" icon="checkmark" loading={saving} disabled={!remote || (form.enabled && !form.cep)} onPress={() => void save()} />
        </BottomBar>
      )}
    </Screen>
  );
}
