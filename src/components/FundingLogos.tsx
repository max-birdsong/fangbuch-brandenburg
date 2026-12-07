import { useState } from 'react';
import { useLang } from '../app';

// Project and Interreg logos (required on project materials), one image from public/logos/.
// If the file is missing, a text line is shown instead.
const LOGO = `${import.meta.env.BASE_URL}logos/oderzusammen-interreg.png`;

export function FundingLogos({ dark = false }: { dark?: boolean }) {
  const { t } = useLang();
  const [missing, setMissing] = useState(false);
  return (
    <div className={`funding ${dark ? 'on-dark' : ''}`}>
      {!missing && <img src={LOGO} alt={t('fundingAlt')} onError={() => setMissing(true)} />}
      {missing && <p className="funding-text">{t('fundingText')}</p>}
    </div>
  );
}
