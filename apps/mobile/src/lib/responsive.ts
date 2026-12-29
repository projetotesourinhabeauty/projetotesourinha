import { useWindowDimensions, type ViewStyle } from 'react-native';

import { useHasMouse } from './desktop';

/**
 * Pontos de quebra do layout (web, tablet e desktop).
 * - celular: < 768px  -> layout atual, barra de abas embaixo
 * - tablet:  >= 768px -> barra de navegação lateral e conteúdo centralizado
 * - tablet largo: >= 1100px -> barra lateral com rótulos e mais colunas nas grades
 * No computador (mouse) com janela >= 768px, o app aparece em formato de celular: ver DesktopFrame.
 */
export const breakpoints = { tablet: 768, desktop: 1100 } as const;

/** Largura máxima do conteúdo das telas em telas grandes. */
export const CONTENT_MAX = 960;
/** Largura máxima de formulários e telas de leitura (login, cadastro, detalhes). */
export const READING_MAX = 560;

/** Largura do app em formato de celular no computador. */
export const PHONE_WIDTH = 430;

export function useResponsive() {
  const { width: windowWidth, height } = useWindowDimensions();
  const isFramed = useHasMouse() && windowWidth >= breakpoints.tablet;
  const width = isFramed ? PHONE_WIDTH : windowWidth;
  const isTablet = width >= breakpoints.tablet;
  const isDesktop = width >= breakpoints.desktop;
  return {
    /** Largura disponível para o app (no computador, a da coluna de celular). */
    width,
    windowWidth,
    /** App em formato de celular dentro de uma janela de computador. */
    isFramed,
    height,
    isPhone: !isTablet,
    isTablet,
    isDesktop,
    /** Quantas colunas cabem numa grade de cartões. */
    columns: isDesktop ? 3 : isTablet ? 2 : 1,
  };
}

/** Centraliza um bloco e limita a largura (não muda nada no celular). */
export function centered(max: number = CONTENT_MAX): ViewStyle {
  return { width: '100%', maxWidth: max, alignSelf: 'center' };
}
