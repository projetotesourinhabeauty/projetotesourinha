import { useLocalSearchParams } from 'expo-router';

import { BookingReports } from '@/components/pet-report';
import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { spacing } from '@/theme';

export default function PetReportScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen>
      <ScreenHeader title="Boletim do pet" subtitle="Como foi o atendimento" />
      <Sheet contentStyle={{ gap: spacing.lg }}>
        <BookingReports bookingId={id} />
      </Sheet>
    </Screen>
  );
}
