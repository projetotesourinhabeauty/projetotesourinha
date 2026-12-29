import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Platform, StyleSheet, View, type ImageStyle, type StyleProp } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';

import { useEntering } from '@/lib/entering';
import { colors } from '@/theme';

const EMBLEM = require('../assets/logo-emblema.webp');
/** Só as partes douradas, já clareadas: é o que aparece onde a faixa de brilho passa. */
const SHINE = require('../assets/logo-emblema-brilho.webp');
const RATIO = 581 / 560;

/** Emblema dourado da marca. */
export function Emblem({ width, style }: { width: number; style?: StyleProp<ImageStyle> }) {
  return (
    <Image
      source={EMBLEM}
      accessibilityLabel="Tesourinha Beauty"
      resizeMode="contain"
      style={[{ width, height: Math.round(width * RATIO) }, style]}
    />
  );
}

const WIDE = require('../assets/logo-horizontal.webp');

/** Logo horizontal dourado, para cabeçalhos escuros dentro do app. */
export function WideLogo({ width = 200 }: { width?: number }) {
  return (
    <Image
      source={WIDE}
      accessibilityLabel="Tesourinha Beauty"
      resizeMode="contain"
      style={{ width, height: Math.round((width * 238) / 800) }}
    />
  );
}

const native = Platform.OS !== 'web';
const TILT = 22;
/** Faixas sobrepostas, da mais larga à mais estreita: juntas formam um brilho de bordas suaves. */
const BANDS = [0.42, 0.34, 0.26, 0.18, 0.1];

/** Emblema com um reflexo de luz que atravessa o ouro sem parar. */
export function ShiningEmblem({ width }: { width: number }) {
  const height = Math.round(width * RATIO);
  const progress = useRef(new Animated.Value(0)).current;
  const [calm, setCalm] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setCalm).catch(() => {});
  }, []);

  useEffect(() => {
    progress.setValue(0);
    const step = (toValue: number, duration: number) =>
      Animated.timing(progress, { toValue, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: native });
    const loop = Animated.loop(calm ? Animated.sequence([step(1, 1200), step(0, 1200)]) : step(1, 1400));
    loop.start();
    return () => loop.stop();
  }, [calm, progress]);

  const reach = width * 0.8;
  const x = progress.interpolate({ inputRange: [0, 1], outputRange: [-reach, reach] });
  const back = progress.interpolate({ inputRange: [0, 1], outputRange: [reach, -reach] });
  const bandHeight = height * 1.6;

  return (
    <View style={{ width, height }}>
      <Emblem width={width} />
      <View style={StyleSheet.absoluteFill} pointerEvents="none" aria-hidden>
        {calm ? (
          // Com "reduzir movimento" ligado, o ouro só clareia e escurece devagar.
          <Animated.Image source={SHINE} style={{ width, height, opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 0.6] }) }} />
        ) : (
          BANDS.map((b) => {
            const bandWidth = width * b;
            // A janela anda e inclina; a imagem dentro dela faz o contrário e por isso fica parada sobre o emblema.
            return (
              <Animated.View
                key={b}
                style={{
                  position: 'absolute',
                  left: (width - bandWidth) / 2,
                  top: (height - bandHeight) / 2,
                  width: bandWidth,
                  height: bandHeight,
                  overflow: 'hidden',
                  opacity: 0.38,
                  transform: [{ translateX: x }, { rotate: `${TILT}deg` }],
                }}>
                <Animated.Image
                  source={SHINE}
                  style={{
                    position: 'absolute',
                    left: (bandWidth - width) / 2,
                    top: (bandHeight - height) / 2,
                    width,
                    height,
                    transform: [{ rotate: `-${TILT}deg` }, { translateX: back }],
                  }}
                />
              </Animated.View>
            );
          })
        )}
      </View>
    </View>
  );
}

/** Tela de carregamento: emblema dourado com brilho sobre fundo preto. */
export function BrandLoading() {
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="Carregando"
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.black }}>
      <ShiningEmblem width={220} />
    </View>
  );
}

/** Cobre o app enquanto a pessoa entra (ver lib/entering.ts). Fica no layout raiz. */
export function EnteringOverlay() {
  const entering = useEntering();
  const [mounted, setMounted] = useState(false);
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (entering) setMounted(true);
    const anim = Animated.timing(opacity, { toValue: entering ? 1 : 0, duration: entering ? 180 : 320, useNativeDriver: native });
    anim.start(({ finished }) => {
      if (finished && !entering) setMounted(false);
    });
    return () => anim.stop();
  }, [entering, opacity]);

  if (!mounted) return null;
  const overlay = (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity, zIndex: 1000 }]} pointerEvents={entering ? 'auto' : 'none'}>
      <BrandLoading />
    </Animated.View>
  );
  // No iPhone o login abre como folha nativa, acima do app; só uma janela própria consegue cobri-la.
  return Platform.OS === 'ios' ? <FullWindowOverlay>{overlay}</FullWindowOverlay> : overlay;
}
