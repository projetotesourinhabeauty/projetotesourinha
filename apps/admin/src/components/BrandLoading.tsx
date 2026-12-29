import shine from '../shared/logo-emblema-brilho.webp'
import emblem from '../shared/logo-emblema.webp'

/** Tela de carregamento: emblema dourado com um reflexo de luz que atravessa o ouro. */
export default function BrandLoading() {
  return (
    <div className="brand-loading" role="progressbar" aria-label="Carregando">
      <div className="brand-loading-emblem">
        <img src={emblem} alt="Tesourinha Beauty" />
        <img src={shine} alt="" className="brand-loading-shine" />
      </div>
    </div>
  )
}
