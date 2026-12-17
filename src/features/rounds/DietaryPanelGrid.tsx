import { useTranslation } from 'react-i18next'
import type { DietaryPanelEntry } from '../../lib/rpc'
import { FoodLabel } from '../../components/FoodLabel'

// Shared by the round page and the brief editor, where a Sender checks it
// while writing. The picture is the message: large, with its name under it and
// nothing else. Whether it is an allergy or a diet is in the picture's own
// meaning, and said in words to a screen reader and on hover.
export function DietaryPanelGrid({ entries }: { entries: DietaryPanelEntry[] | undefined }) {
  const { t } = useTranslation()

  if (entries && entries.length === 0) {
    return <p className="muted">{t('dietary.panelEmpty')}</p>
  }

  return (
    <div className="allergy-grid">
      {entries?.map((d, i) => (
        <div key={i} className="allergy-card" title={t(`dietary.kind.${d.kind}`)}>
          <span className="visually-hidden">{t(`dietary.kind.${d.kind}`)}</span>
          {/* Since the grid, a label is either one of our codes or something
              somebody typed. FoodLabel is what keeps CELERY from reaching a
              French table as the English word it is stored as. */}
          <FoodLabel label={d.label} stacked />
        </div>
      ))}
    </div>
  )
}
