import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, View } from 'react-native';

import { BottomBar, Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Badge, Button, EmptyState, Field, Text } from '@/components/ui';
import { formatWhen } from '@/data/booking-payment';
import { toBrDate } from '@/data/pets';
import { kindLabel, loadRequest, REQUEST_STATUS, sayToConcierge, type ConciergeMessage, type ConciergeRequest } from '@/data/prive';
import { notify } from '@/lib/confirm';
import { colors, radius, spacing } from '@/theme';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function ConciergeThread() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<{ request: ConciergeRequest; messages: ConciergeMessage[] } | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const load = useCallback(() => loadRequest(id).then((d) => { setData(d); setError(''); }, (e) => setError(message(e))), [id]);
  // Enquanto a conversa está aberta, busca respostas novas de tempos em tempos.
  useFocusEffect(useCallback(() => {
    void load();
    const t = setInterval(() => void load(), 20_000);
    return () => clearInterval(t);
  }, [load]));

  const send = async () => {
    setSending(true);
    try {
      await sayToConcierge(id, text);
      setText('');
      await load();
    } catch (e) {
      notify('Não foi possível enviar', message(e));
    }
    setSending(false);
  };
  const r = data?.request;
  const open = r && (r.status === 'novo' || r.status === 'em_andamento');

  return (
    <Screen>
      <ScreenHeader title={r ? kindLabel(r.kind) : 'Concierge'} subtitle={r ? [r.wantedOn && toBrDate(r.wantedOn), r.area].filter(Boolean).join(' · ') || undefined : undefined} right={r && <Badge {...REQUEST_STATUS[r.status]} />} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Sheet contentStyle={{ gap: spacing.md, paddingBottom: 220 }}>
          {error && !data ? (
            <EmptyState icon="cloud-offline-outline" title="Não foi possível carregar" text={error} action="Tentar de novo" onAction={() => void load()} />
          ) : !data ? (
            <ActivityIndicator color={colors.brand} />
          ) : (
            data.messages.map((m) => (
              <View key={m.id} style={{ alignSelf: m.fromTeam ? 'flex-start' : 'flex-end', maxWidth: '84%', padding: spacing.md, borderRadius: radius.lg, backgroundColor: m.fromTeam ? colors.surface : colors.black, gap: 4 }}>
                {m.fromTeam && <Text variant="caption2" color={colors.brand}>EQUIPE PRIVÉ</Text>}
                <Text variant="subhead" color={m.fromTeam ? colors.text : colors.white}>{m.body}</Text>
                <Text variant="caption2" color={m.fromTeam ? colors.textTertiary : colors.textOnDarkSecondary}>{formatWhen(m.createdAt)}</Text>
              </View>
            ))
          )}
          {r && !open && <Text variant="footnote" color={colors.textSecondary} align="center">Este pedido foi encerrado. Se precisar, abra um novo.</Text>}
        </Sheet>
      </KeyboardAvoidingView>
      {open && (
        <BottomBar>
          <View style={{ gap: spacing.sm }}>
            <Field label="Mensagem" value={text} onChangeText={setText} maxLength={2000} />
            <Button title="Enviar" icon="paper-plane" size="md" loading={sending} disabled={!text.trim()} onPress={() => void send()} />
          </View>
        </BottomBar>
      )}
    </Screen>
  );
}
