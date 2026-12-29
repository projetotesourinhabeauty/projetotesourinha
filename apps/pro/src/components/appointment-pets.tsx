import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Avatar, Badge, Button, Card, Chip, Text } from '@/components/ui';
import { COATS, petAge, petBuild, petSummary, proposePetSize, setPetStage, signedUrls, SIZES, STAGE_LABEL, STAGES, TEMPERAMENTS, toBrDate, vaccineLabel, vaccinesOf, type PetVaccine } from '@/data/pets';
import type { BookingPet, PetCoat, PetSize, PetStage } from '@/data/types';
import { notify } from '@/lib/confirm';
import { formatPrice } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { callPhone } from '@/pro/contact';
import { todayKey } from '@/pro/time';
import type { Appointment } from '@/pro/types';
import { usePro } from '@/store/pro-store';
import { colors, radius, spacing } from '@/theme';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Pets do atendimento: alertas, vacinas, etapas do dia, correção de porte e boletim. */
export function AppointmentPets({ appt }: { appt: Appointment }) {
  const { refresh } = usePro();
  const [vaccines, setVaccines] = useState<Record<string, PetVaccine[]>>({});
  const [busy, setBusy] = useState<PetStage | null>(null);
  const pets = appt.pets ?? [];
  const ids = pets.map((p) => p.petId).join(',');
  useFocusEffect(useCallback(() => {
    // Ao voltar para a tela, traz a resposta do tutor sobre o novo preço e o boletim salvo.
    void refresh();
    if (ids) void vaccinesOf(ids.split(',')).then(setVaccines, () => {});
  }, [ids, refresh]));

  const theDay = appt.date <= todayKey();
  const open = appt.status === 'confirmado';
  const stages = STAGES[appt.pickup ? 'leva_traz' : appt.atHome ? 'domicilio' : 'local'];
  const at = appt.petStage ? stages.indexOf(appt.petStage) : -1;
  const next = stages[at + 1];

  const advance = async (stage: PetStage) => {
    setBusy(stage);
    try {
      await setPetStage(appt.id, stage);
      haptic.success();
      await refresh();
    } catch (e) {
      notify('Não foi possível avisar', message(e));
    }
    setBusy(null);
  };

  return (
    <View style={{ gap: spacing.md }}>
      {open && (
        <Card style={{ gap: spacing.md }}>
          <Text variant="headline">Etapas do atendimento</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {stages.map((s, i) => (
              <View key={s} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon name={i <= at ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={i <= at ? colors.success : colors.textTertiary} />
                <Text variant="footnote" color={i <= at ? colors.text : colors.textSecondary}>{STAGE_LABEL[s]}</Text>
              </View>
            ))}
          </View>
          {theDay && next && <Button title={`Avisar tutor: ${STAGE_LABEL[next].toLowerCase()}`} icon="notifications-outline" size="md" loading={busy === next} onPress={() => void advance(next)} />}
          {!theDay && <Text variant="footnote" color={colors.textSecondary}>No dia, você avisa cada etapa com um toque e o tutor acompanha pelo app.</Text>}
        </Card>
      )}
      {pets.map((p) => <PetCard key={p.petId} appt={appt} pet={p} vaccines={vaccines[p.petId]} canEdit={open && theDay} canReport={theDay && (open || appt.status === 'concluido')} />)}
    </View>
  );
}

function PetCard({ appt, pet, vaccines, canEdit, canReport }: { appt: Appointment; pet: BookingPet; vaccines?: PetVaccine[]; canEdit: boolean; canReport: boolean }) {
  const { refresh } = usePro();
  const [fixing, setFixing] = useState(false);
  const [size, setSize] = useState<PetSize>(pet.size);
  const [coat, setCoat] = useState<PetCoat>(pet.coat);
  const [busy, setBusy] = useState(false);
  const alerts = [pet.temperament === 'reativo' && 'Reativo: pode morder. Use focinheira e trabalhe com calma.', pet.allergies && `Alergia: ${pet.allergies}`].filter((x): x is string => !!x);

  const propose = async () => {
    setBusy(true);
    try {
      const res = await proposePetSize(appt.id, pet.petId, size, coat);
      haptic.success();
      setFixing(false);
      if (res === 'pendente') notify('Enviado ao tutor', 'O preço só muda se ele aceitar no app. Avisamos você da resposta.');
      await refresh();
    } catch (e) {
      notify('Não foi possível corrigir', message(e));
    }
    setBusy(false);
  };
  const openPhoto = async (path: string) => {
    try {
      const [url] = await signedUrls([path]);
      if (url) await Linking.openURL(url);
    } catch (e) {
      notify('Não foi possível abrir a foto', message(e));
    }
  };

  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Avatar name={pet.name} uri={pet.photoUrl} size={56} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="headline">{pet.name}</Text>
          <Text variant="footnote" color={colors.textSecondary}>{petSummary(pet)}</Text>
          <Text variant="footnote" color={colors.textSecondary}>
            {[petAge(pet.birthDate), pet.weightKg && `${String(pet.weightKg).replace('.', ',')} kg`, TEMPERAMENTS.find((t) => t.id === pet.temperament)?.label].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Text variant="subhead" weight="600">{formatPrice(pet.price)}</Text>
      </View>

      {alerts.map((a) => (
        <View key={a} style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center', padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.dangerSoft }}>
          <Icon name="alert-circle" size={18} color={colors.danger} />
          <Text variant="subhead" weight="600" color={colors.danger} style={{ flex: 1 }}>{a}</Text>
        </View>
      ))}
      {!!pet.notes && <Text variant="subhead" color={colors.textSecondary}>{pet.notes}</Text>}

      {vaccines && (
        <View style={{ gap: spacing.sm }}>
          <Text variant="footnote" weight="600" color={colors.textSecondary}>VACINAS</Text>
          {vaccines.length === 0 && <Text variant="footnote" color={colors.textSecondary}>Nenhuma cadastrada. Peça a carteirinha na chegada.</Text>}
          {vaccines.map((v) => {
            const late = v.expiresOn < appt.date;
            return (
              <View key={v.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Icon name={late ? 'alert-circle-outline' : 'checkmark-circle'} size={16} color={late ? colors.danger : colors.success} />
                <Text variant="footnote" style={{ flex: 1 }}>{vaccineLabel(v)} · {late ? 'venceu' : 'até'} {toBrDate(v.expiresOn)}</Text>
                {v.photoPath && <Text variant="footnote" weight="600" color={colors.brand} accessibilityRole="button" onPress={() => void openPhoto(v.photoPath!)}>Ver foto</Text>}
              </View>
            );
          })}
        </View>
      )}
      {(pet.vetName || pet.vetPhone) && (
        <Button title={`Veterinário: ${pet.vetName ?? pet.vetPhone}`} icon="call-outline" size="sm" variant="outline" disabled={!pet.vetPhone} onPress={() => callPhone(pet.vetPhone!)} />
      )}

      {pet.proposal && pet.proposal !== 'aceita' && (
        <Text variant="footnote" color={pet.proposal === 'recusada' ? colors.danger : colors.textSecondary}>
          {petBuild(pet.proposedSize!, pet.proposedCoat!)} por {formatPrice(pet.proposedPrice ?? pet.price)}: {pet.proposal === 'pendente' ? 'esperando o tutor aceitar no app.' : 'o tutor não aceitou. Combine antes de começar.'}
        </Text>
      )}
      {fixing && (
        <View style={{ gap: spacing.md }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{SIZES.map((s) => <Chip key={s.id} label={s.label} active={s.id === size} onPress={() => setSize(s.id)} />)}</View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{COATS.map((c) => <Chip key={c.id} label={`Pelagem ${c.label.toLowerCase()}`} active={c.id === coat} onPress={() => setCoat(c.id)} />)}</View>
          <Button title="Enviar correção" size="md" loading={busy} disabled={size === pet.size && coat === pet.coat} onPress={() => void propose()} />
          <Button title="Voltar" size="sm" variant="ghost" onPress={() => setFixing(false)} />
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
        {canEdit && !fixing && <Button title="Corrigir porte" icon="create-outline" size="sm" variant="outline" full={false} onPress={() => setFixing(true)} />}
        {canReport && <Button title={pet.hasReport ? 'Editar boletim' : 'Fazer boletim'} icon="camera-outline" size="sm" full={false} variant={pet.hasReport ? 'outline' : 'primary'} onPress={() => router.push({ pathname: '/pet-report/[id]', params: { id: appt.id, pet: pet.petId } })} />}
        {pet.hasReport && <Badge label="BOLETIM ENVIADO" tone="success" icon="checkmark" />}
      </View>
    </Card>
  );
}
