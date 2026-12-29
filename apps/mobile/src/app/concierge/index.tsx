import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Badge, Button, EmptyState, ListGroup, ListRow } from '@/components/ui';
import { kindLabel, listRequests, REQUEST_STATUS, type ConciergeRequest } from '@/data/prive';
import { formatDayShort } from '@/lib/format';
import { colors, spacing } from '@/theme';

export default function ConciergeList() {
  const [list, setList] = useState<ConciergeRequest[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { listRequests().then((l) => { setList(l); setError(''); }, (e) => setError(e instanceof Error ? e.message : String(e))); }, []);
  useFocusEffect(load);
  return (
    <Screen>
      <ScreenHeader title="Concierge" subtitle="Seus pedidos à equipe Privé" />
      <Sheet contentStyle={{ gap: spacing.lg }}>
        {error ? (
          <EmptyState icon="cloud-offline-outline" title="Não foi possível carregar" text={error} action="Tentar de novo" onAction={load} />
        ) : !list ? (
          <ActivityIndicator color={colors.brand} />
        ) : list.length === 0 ? (
          <EmptyState icon="chatbubbles-outline" title="Nenhum pedido ainda" text="Conte o que você precisa e a equipe responde por aqui." action="Fazer um pedido" onAction={() => router.push('/concierge/new')} />
        ) : (
          <>
            <ListGroup>
              {list.map((r) => (
                <ListRow key={r.id} icon="diamond-outline" title={kindLabel(r.kind)} subtitle={[`Aberto em ${formatDayShort(r.createdAt)}`, r.area].filter(Boolean).join(' · ')} right={<Badge {...REQUEST_STATUS[r.status]} />} onPress={() => router.push({ pathname: '/concierge/[id]', params: { id: r.id } })} />
              ))}
            </ListGroup>
            <Button title="Novo pedido" icon="add" onPress={() => router.push('/concierge/new')} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}
