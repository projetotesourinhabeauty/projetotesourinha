import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { fromDraft, PetTableEditor, toDraft } from '@/components/pet-table';
import { Segmented, Stepper, Toggle } from '@/components/pro';
import { BottomBar, Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Button, Card, EmptyState, Field, IconTile, ListGroup, ListRow, Text } from '@/components/ui';
import { findService, isPet } from '@/data/catalog';
import type { ServicePlace } from '@/data/types';
import { confirm } from '@/lib/confirm';
import { formatDuration, formatPrice } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { usePro } from '@/store/pro-store';
import { colors, spacing } from '@/theme';

const PLACES = [['local', 'No local'], ['domicilio', 'A domicílio'], ['ambos', 'Os dois']] as const;

export default function ServiceEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const service = findService(id);
  const { offers, updateService, toggleService, profile, updateProfile } = usePro();
  const offer = offers(id);
  const [price, setPrice] = useState(offer ? String(offer.price) : '');
  const [duration, setDuration] = useState(offer?.durationMin ?? service?.durationMin ?? 60);

  const [place, setPlace] = useState<ServicePlace>(offer?.place ?? 'local');

  const pet = !!service && isPet(service);
  const [table, setTable] = useState(() => toDraft(offer?.petTable, offer?.price ?? service?.priceFrom ?? 60, offer?.durationMin ?? service?.durationMin ?? 60));
  const [pickup, setPickup] = useState(!!offer?.pickup);
  const [vaccines, setVaccines] = useState(!!profile?.petVaccinesRequired);
  const [privePrice, setPrivePrice] = useState(offer?.privePrice ? String(offer.privePrice).replace('.', ',') : '');

  if (!service || !offer) {
    return (
      <Screen>
        <ScreenHeader title="Serviço" />
        <Sheet>
          <EmptyState icon="cut-outline" title="Serviço fora do seu perfil" text="Ative o serviço na aba Serviços para definir preço e duração." />
        </Sheet>
      </Screen>
    );
  }

  const petTable = pet ? fromDraft(table) : null;
  const rates = Object.values(petTable?.sizes ?? {});
  // No Pet Show, o preço e o tempo "a partir de" são os do menor porte atendido.
  const priceNum = pet ? Math.min(...rates.map((r) => r.price)) : Number(price.replace(',', '.')) || 0;
  const minutes = pet ? Math.min(...rates.map((r) => r.min)) : duration;
  const priveNum = Number(privePrice.replace(',', '.')) || 0;
  const valid = pet ? !!petTable : priceNum > 0;
  const bump = (delta: number) => setPrice(String(Math.max(0, Math.round(priceNum + delta))));

  const save = () => {
    updateService(id, {
      price: priceNum,
      durationMin: minutes,
      place,
      ...(pet ? { petTable: petTable!, pickup: pickup && place !== 'domicilio' } : {}),
      ...(!pet && profile?.prive ? { privePrice: priveNum > 0 ? priveNum : null } : {}),
    });
    if (pet && vaccines !== !!profile?.petVaccinesRequired) updateProfile({ petVaccinesRequired: vaccines });
    haptic.success();
    router.back();
  };

  return (
    <Screen>
      <ScreenHeader title={service.name} subtitle={service.description} />
      <Sheet contentStyle={{ gap: spacing.xxl, paddingBottom: 200 }}>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <IconTile icon={service.icon} size={48} />
          <View style={{ flex: 1 }}>
            <Text variant="footnote" color={colors.textSecondary}>Como aparece para o cliente</Text>
            <Text variant="title3" weight="700">{!valid ? 'Complete os preços' : pet ? `A partir de ${formatPrice(priceNum)}` : formatPrice(priceNum)}</Text>
            <Text variant="footnote" color={colors.textSecondary}>{pet ? 'O cliente vê o preço exato pelo porte do pet' : `${formatDuration(duration)} de atendimento`}</Text>
          </View>
        </Card>

        {pet ? <PetTableEditor value={table} onChange={setTable} /> : <>
        <View style={{ gap: spacing.md }}>
          <Field label="Seu preço (R$)" icon="cash-outline" value={price} onChangeText={(t) => setPrice(t.replace(/[^\d,.]/g, ''))} keyboardType="decimal-pad" />
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            {[-10, -5, 5, 10].map((d) => (
              <Button key={d} title={`${d > 0 ? '+' : '−'} R$ ${Math.abs(d)}`} size="sm" variant="outline" style={{ flex: 1 }} onPress={() => bump(d)} />
            ))}
          </View>
          <Text variant="footnote" color={colors.textSecondary} style={{ marginLeft: 4 }}>
            Referência no app: a partir de {formatPrice(service.priceFrom)}.
          </Text>
        </View>

        <Card style={{ alignItems: 'center', gap: spacing.sm }}>
          <Stepper
            label="Duração"
            value={formatDuration(duration)}
            onMinus={() => setDuration((d) => Math.max(15, d - 15))}
            onPlus={() => setDuration((d) => Math.min(480, d + 15))}
          />
          <Text variant="caption" color={colors.textSecondary} align="center">A agenda reserva esse tempo a cada atendimento.</Text>
        </Card>

        {profile?.prive && (
          <View style={{ gap: spacing.sm }}>
            <Field label="Preço Privé (R$)" icon="diamond-outline" value={privePrice} onChangeText={(t) => setPrivePrice(t.replace(/[^\d,.]/g, ''))} keyboardType="decimal-pad" placeholder="Fora do Privé" />
            <Text variant="footnote" color={colors.textSecondary} style={{ marginLeft: 4 }}>Cobrado só nas reservas feitas pela área Privé. Em branco, este serviço não aparece lá.</Text>
          </View>
        )}
        </>}

        <View style={{ gap: spacing.sm }}>
          <Text variant="headline">Onde você atende</Text>
          <Segmented options={PLACES} value={place} onChange={setPlace} />
          {place !== 'local' && (
            <>
              <Text variant="footnote" color={colors.textSecondary}>
                O cliente só consegue marcar a domicílio com o atendimento a domicílio ligado no seu perfil. A taxa de deslocamento é somada ao preço.
              </Text>
              <Button title="Configurar raio e taxa" variant="outline" size="sm" icon="navigate-outline" onPress={() => router.push('/home-service')} />
            </>
          )}
        </View>

        {pet && (
          <ListGroup footer="Leva e traz usa o raio, a taxa e o tempo de trajeto do atendimento a domicílio, que precisa estar ligado. A exigência de vacinas vale para todos os seus serviços de pet.">
            {place !== 'domicilio' && <ListRow icon="car-outline" title="Leva e traz" subtitle="Você busca o pet e devolve em casa" right={<Toggle value={pickup} label="Leva e traz" onChange={setPickup} />} />}
            {place === 'local' && pickup && <ListRow icon="navigate-outline" title="Configurar raio e taxa" onPress={() => router.push('/home-service')} />}
            <ListRow icon="shield-checkmark-outline" title="Exigir vacinas em dia" subtitle="Raiva e múltipla válidas no dia do atendimento" right={<Toggle value={vaccines} label="Exigir vacinas em dia" onChange={setVaccines} />} />
          </ListGroup>
        )}

        <Button
          title="Deixar de oferecer"
          variant="ghost"
          icon="trash-outline"
          onPress={() =>
            confirm('Remover serviço?', 'Ele deixa de aparecer no seu perfil. Atendimentos já marcados continuam valendo.', 'Remover', () => {
              toggleService(id, offer);
              router.back();
            })
          }
        />
      </Sheet>
      <BottomBar>
        <Button title="Salvar" icon="checkmark" onPress={save} disabled={!valid} />
      </BottomBar>
    </Screen>
  );
}
