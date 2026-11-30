import { useWindowDimensions, type ViewStyle } from 'react-native';

/**
 * Pontos de quebra do layout (web, tablet e desktop).
 * - celular: < 768px  -> layout atual, barra de abas embaixo
 * - tablet:  >= 768px -> barra de navegação lateral e conteúdo centralizado
 * - desktop: >= 1100px -> mais colunas nas grades
 */
export const breakpoints = { tablet: 768, desktop: 1100 } as const;

/** Largura máxima do conteúdo das telas em telas grandes. */
export const CONTENT_MAX = 960;
/** Largura máxima de formulários e telas de leitura (login, cadastro, detalhes). */
export const READING_MAX = 560;

export function useResponsive() {
  const { width, height } = useWindowDimensions();
  const isTablet = width >= breakpoints.tablet;
  const isDesktop = width >= breakpoints.desktop;
  return {
    width,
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
