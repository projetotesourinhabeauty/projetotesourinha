import { useEffect, useState } from 'react'

import { getCommissionOnTravel, saveCommissionOnTravel } from '../data/commission'
import { Switch, useToast } from './ui'

/** Comissão sobre a taxa de deslocamento (domicílio e leva e traz). Aparece em Comissões e em Ajustes. */
export default function TravelCommission({ onError }: { onError: (msg: string) => void }) {
  const toast = useToast()
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => {
    getCommissionOnTravel().then(setOn, (e: Error) => onError(e.message))
  }, [onError])

  const toggle = async (v: boolean) => {
    const question = v
      ? 'Cobrar comissão também sobre a taxa de deslocamento?\n\nVale já nas próximas reservas a domicílio, sem o prazo de aviso aos parceiros. Quem atende a domicílio recebe um aviso agora.'
      : 'Deixar de cobrar comissão sobre a taxa de deslocamento?\n\nVale já nas próximas reservas a domicílio. Quem atende a domicílio recebe um aviso agora.'
    if (!window.confirm(question)) return
    try {
      await saveCommissionOnTravel(v)
      setOn(v)
      toast(v ? 'Comissão sobre o deslocamento ligada' : 'Comissão sobre o deslocamento desligada')
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="card card-pad" style={{ marginTop: 18, display: 'flex', alignItems: 'center', gap: 16 }}>
      <div style={{ flex: 1 }}>
        <h3 style={{ margin: '0 0 6px', fontSize: 17 }}>Comissão sobre a taxa de deslocamento</h3>
        <p className="muted" style={{ fontSize: 13.5, margin: 0, lineHeight: 1.5 }}>
          {on
            ? 'Ligada: no domicílio e no leva e traz, a comissão vale sobre o serviço e o deslocamento.'
            : 'Desligada: no domicílio e no leva e traz, a comissão vale só sobre o serviço, e o deslocamento fica com o profissional.'}
        </p>
      </div>
      {on !== null && <Switch on={on} label="Comissão sobre a taxa de deslocamento" onChange={(v) => void toggle(v)} />}
    </div>
  )
}
