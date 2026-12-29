import QRCode from 'qrcode';
import { useMemo, type ReactNode } from 'react';
import { Image, View, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { breakpoints, PHONE_WIDTH, useResponsive } from '@/lib/responsive';
import { colors, radius, spacing, type } from '@/theme';
import { Text } from './ui';

const QR_SIZE = 148;

/** Emblema da marca ao lado do app (mesma proporção do arquivo: 560 x 581). */
const EMBLEMA = require('../assets/logo-emblema.webp');
const EMBLEMA_SIZE = { width: 260, height: Math.round((260 * 581) / 560) };

/** A barra de rolagem do computador fica fina e discreta dentro da coluna. */
const SCROLLBAR_CSS = '*{scrollbar-width:thin;scrollbar-color:rgba(120,120,128,0.4) transparent}';

/** Endereço deste app no site (ex.: https://site/app/), para abrir no celular. */
function appUrl() {
  const pwa = (globalThis as { __TESOURINHA_PWA__?: { scope?: string } }).__TESOURINHA_PWA__;
  return window.location.origin + (pwa?.scope ?? '/');
}

function QrCode({ value }: { value: string }) {
  const { size, path } = useMemo(() => {
    const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' });
    let d = '';
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
    }
    return { size: modules.size, path: d };
  }, [value]);
  return (
    <View
      role="img"
      aria-label={`QR code para abrir ${value}`}
      style={{ backgroundColor: colors.white, padding: spacing.lg, borderRadius: radius.lg }}>
      <Svg width={QR_SIZE} height={QR_SIZE} viewBox={`0 0 ${size} ${size}`}>
        <Path d={path} fill={colors.black} />
      </Svg>
    </View>
  );
}

/**
 * No computador, mostra o app numa coluna do tamanho de um celular, com a marca e o QR code ao lado.
 * A árvore é a mesma em todos os tamanhos: redimensionar a janela não reinicia a tela aberta.
 */
export function DesktopFrame({ appName, children }: { appName: string; children: ReactNode }) {
  const { isFramed, windowWidth } = useResponsive();
  const showSides = isFramed && windowWidth >= breakpoints.desktop;
  const column: ViewStyle = isFramed
    ? { width: PHONE_WIDTH, overflow: 'hidden', boxShadow: '0 0 0 1px rgba(255,255,255,0.08), 0 0 60px rgba(0,0,0,0.5)' }
    : { flex: 1 };

  return (
    <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'center', backgroundColor: isFramed ? colors.ink : colors.black }}>
      {isFramed && <style key="rolagem">{SCROLLBAR_CSS}</style>}
      {showSides && (
        <View key="marca" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xxxl }}>
          <Image source={EMBLEMA} accessibilityLabel="Tesourinha Beauty" resizeMode="contain" style={EMBLEMA_SIZE} />
        </View>
      )}
      <View key="app" style={column}>
        {children}
      </View>
      {showSides && (
        <View key="qr" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xxxl, gap: spacing.lg }}>
          <QrCode value={appUrl()} />
          <View style={{ gap: spacing.xs, maxWidth: 240 }}>
            <Text style={[type.headline, { color: colors.white, textAlign: 'center' }]}>Abra no seu celular</Text>
            <Text style={[type.footnote, { color: colors.textOnDarkSecondary, textAlign: 'center' }]}>
              Aponte a câmera para o código e use o {appName} no celular.
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}
