import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Stepper } from '@/components/pro';
import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Badge, Button, Card, Chip, EmptyState, Field, ListGroup, ListRow, Text } from '@/components/ui';
import { confirm, notify } from '@/lib/confirm';
import { formatDayShort, formatPrice } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { addReserved, applyPrive, getPrivePath, listReserved, removeReserved, type PrivePath, type ReservedHour } from '@/pro/prive';
import { fromMin, toMin, WEEKDAY_ABBR } from '@/pro/time';
import { usePro } from '@/store/pro-store';
import { colors, spacing } from '@/theme';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const br = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

export default function ProPrive() {
  const { services } = usePro();
  const [path, setPath] = useState<PrivePath | null>(null);
  const [hours, setHours] = useState<ReservedHour[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const p = await getPrivePath();
      if (p.prive) setHours(await listReserved());
      setPath(p);
      setError('');
    } catch (e) {
      setError(message(e));
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const offered = services.filter((s) => s.privePrice != null).length;

  return (
    <Screen>
      <ScreenHeader title="Tesourinha Privé" subtitle={path?.prive ? 'Você faz parte da seleção' : 'Meu caminho para o Privé'} right={path?.prive && <Badge label="PRIVÉ" tone="gold" icon="diamond-outline" />} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Sheet contentStyle={{ gap: spacing.xxl }}>
          {error ? (
            <EmptyState icon="cloud-offline-outline" title="Não foi possível carregar" text={error} action="Tentar de novo" onAction={() => void load()} />
          ) : !path ? (
            <ActivityIndicator color={colors.brand} />
          ) : (
            <>
              {!path.prive && (
                <Text variant="subhead" color={colors.textSecondary}>
                  Clientes Privé pagam o seu preço Privé, escolhem horários reservados e têm atendimento da equipe. O selo é dado pela curadoria a quem mantém os critérios abaixo.
                </Text>
              )}
              {path.belowUntil && (
                <Card style={{ backgroundColor: colors.dangerSoft }}>
                  <Text variant="subhead" weight="600" color={colors.danger}>Seus números estão abaixo dos critérios. Recupere até {formatDayShort(path.belowUntil)} para manter o selo.</Text>
                </Card>
              )}
              <ListGroup title="Critérios">
                <Goal ok={path.rating >= path.minRating} title="Avaliação média" text={`${br(path.rating)} · precisa de ${br(path.minRating)} ou mais`} />
                <Goal ok={path.done >= path.minDone} title="Atendimentos concluídos pelo app" text={path.done >= path.minDone ? `${path.done} concluídos` : `${path.done} de ${path.minDone}`} />
                <Goal ok={path.cancelPercent <= path.maxCancel} title="Cancelamentos feitos por você" text={`${br(path.cancelPercent)}% em 12 meses · até ${br(path.maxCancel)}%`} />
              </ListGroup>
              <ListGroup title="Comissão" footer="Vale só para reservas feitas pela área Privé. As outras seguem a sua comissão normal.">
                {path.rules.length ? (
                  path.rules.map((r, i) => (
                    <ListRow key={i} icon="pricetag-outline" title={`${br(r.percent)}% nas reservas Privé`} subtitle={[r.startsAt && `a partir de ${formatDayShort(r.startsAt)}`, r.endsAt && `até ${formatDayShort(r.endsAt)}`, r.cap != null && `no máximo ${formatPrice(r.cap)}`].filter(Boolean).join(' · ') || undefined} />
                  ))
                ) : (
                  <ListRow icon="pricetag-outline" title="A mesma das suas outras reservas" />
                )}
              </ListGroup>
              {path.prive ? (
                <>
                  <ListGroup title="Serviços" footer={offered ? undefined : 'Sem preço Privé, você ainda não aparece para os membros.'}>
                    <ListRow icon="diamond-outline" title={offered ? `${offered} ${offered === 1 ? 'serviço' : 'serviços'} no Privé` : 'Definir preços Privé'} subtitle="O preço Privé fica dentro de cada serviço" onPress={() => router.push('/(tabs)/services')} />
                  </ListGroup>
                  <Reserved hours={hours} onChange={load} />
                </>
              ) : (
                <Apply path={path} onSent={load} />
              )}
            </>
          )}
        </Sheet>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const Goal = ({ ok, title, text }: { ok: boolean; title: string; text: string }) => (
  <ListRow left={<Icon name={ok ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={ok ? colors.success : colors.textTertiary} />} title={title} subtitle={text} />
);

function Apply({ path, onSent }: { path: PrivePath; onSent: () => Promise<void> }) {
  const [text, setText] = useState('');
  const [portfolio, setPortfolio] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (path.application?.status === 'pendente') return <Card><Text variant="headline">Candidatura em análise</Text><Text variant="subhead" color={colors.textSecondary}>A curadoria vai olhar seu perfil e avisar por aqui.</Text></Card>;
  if (path.area === 'desligada') return null;
  const refused = path.application?.status === 'recusada' && (
    <Card><Text variant="headline">Sua última candidatura não foi aprovada</Text>{!!path.application.note && <Text variant="subhead" color={colors.textSecondary}>{path.application.note}</Text>}</Card>
  );
  if (!path.meets) return <>{refused}<Text variant="subhead" color={colors.textSecondary}>Quando os três critérios estiverem marcados, a candidatura abre aqui. A curadoria também pode convidar você antes disso.</Text></>;

  const send = async () => {
    setSaving(true);
    setError('');
    try {
      await applyPrive(text, portfolio, path.ndaVersion);
      haptic.success();
      await onSent();
    } catch (e) {
      haptic.warning();
      setError(message(e));
    }
    setSaving(false);
  };
  return (
    <View style={{ gap: spacing.lg }}>
      {refused}
      <Text variant="headline">Candidatar-se</Text>
      <Field label="Seu trabalho e experiência" value={text} onChangeText={setText} multiline maxLength={1500} placeholder="Especialidades, eventos e clientes que já atendeu (sem citar nomes)" />
      <Field label="Portfólio (opcional)" value={portfolio} onChangeText={setPortfolio} maxLength={300} placeholder="Instagram ou site" autoCapitalize="none" />
      <Card style={{ gap: spacing.md }}>
        <Pressable onPress={() => setAgreed((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon name={agreed ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={agreed ? colors.brand : colors.textTertiary} />
          <Text variant="subhead" style={{ flex: 1 }}>Li e aceito o termo de sigilo</Text>
        </Pressable>
        <Pressable onPress={() => setReading((v) => !v)} accessibilityRole="button" hitSlop={8}><Text variant="footnote" weight="600" color={colors.brand}>{reading ? 'Fechar o termo' : 'Ler o termo'}</Text></Pressable>
        {reading && <Text variant="footnote" color={colors.textSecondary}>{path.nda}</Text>}
      </Card>
      {!!error && <Text variant="footnote" color={colors.danger}>{error}</Text>}
      <Button title="Enviar candidatura" icon="paper-plane" loading={saving} disabled={!agreed || text.trim().length < 20} onPress={() => void send()} />
    </View>
  );
}

function Reserved({ hours, onChange }: { hours: ReservedHour[]; onChange: () => Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [weekday, setWeekday] = useState(5);
  const [start, setStart] = useState(toMin('18:00'));
  const [end, setEnd] = useState(toMin('20:00'));
  const [saving, setSaving] = useState(false);

  const add = async () => {
    setSaving(true);
    try {
      await addReserved({ weekday, start: fromMin(start), end: fromMin(end) });
      haptic.success();
      setAdding(false);
      await onChange();
    } catch (e) {
      notify('Não foi possível reservar', message(e));
    }
    setSaving(false);
  };
  return (
    <View style={{ gap: spacing.md }}>
      <ListGroup title="Horários reservados" footer="Nestas faixas, dentro do seu expediente, só membros Privé conseguem marcar.">
        {hours.length ? (
          hours.map((h) => (
            <ListRow
              key={h.id}
              icon="time-outline"
              title={`${WEEKDAY_ABBR[h.weekday]} · ${h.start} às ${h.end}`}
              right={
                <Pressable hitSlop={10} accessibilityRole="button" accessibilityLabel={`Liberar ${WEEKDAY_ABBR[h.weekday]} ${h.start}`} onPress={() => confirm('Liberar este horário?', 'Ele volta a aparecer para todos os clientes.', 'Liberar', () => void removeReserved(h.id).then(onChange, (e) => notify('Não foi possível liberar', message(e))))}>
                  <Icon name="trash-outline" size={18} color={colors.textTertiary} />
                </Pressable>
              }
            />
          ))
        ) : (
          <ListRow icon="time-outline" title="Nenhum horário reservado" />
        )}
      </ListGroup>
      {adding ? (
        <Card style={{ gap: spacing.lg }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{WEEKDAY_ABBR.map((d, i) => <Chip key={d} label={d} active={i === weekday} onPress={() => setWeekday(i)} />)}</View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
            <Stepper label="Das" value={fromMin(start)} onMinus={() => setStart((v) => Math.max(0, v - 30))} onPlus={() => setStart((v) => Math.min(end - 30, v + 30))} />
            <Stepper label="Até" value={fromMin(end)} onMinus={() => setEnd((v) => Math.max(start + 30, v - 30))} onPlus={() => setEnd((v) => Math.min(23 * 60 + 30, v + 30))} />
          </View>
          <Button title="Reservar para membros" size="md" loading={saving} onPress={() => void add()} />
          <Button title="Cancelar" size="sm" variant="ghost" onPress={() => setAdding(false)} />
        </Card>
      ) : (
        <Button title="Reservar um horário" icon="add" variant="outline" size="md" onPress={() => setAdding(true)} />
      )}
    </View>
  );
}
