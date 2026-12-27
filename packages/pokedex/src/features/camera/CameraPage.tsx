import React, { Suspense } from 'react';
import { useSearchParams } from 'react-router';
import { Tabs } from '@forma/ui';
import WhoIsThis from './who/WhoIsThis';
import { useCameraText } from './messages';
import './camera.css';

/** Its own chunk: the card matcher carries every creature name in eight languages. */
const ReadMyCard = React.lazy(() => import('./card/ReadMyCard'));

export type CameraMode = 'who' | 'card';
const isMode = (value: string | null): value is CameraMode => value === 'who' || value === 'card';

/**
 * /camera?mode=who|card: one place for photos, two things to do with them.
 * The tab follows the URL, so each mode can be linked and bookmarked.
 */
const CameraPage: React.FC = () => {
  const t = useCameraText();
  const [params, setParams] = useSearchParams();
  const raw = params.get('mode');
  const mode: CameraMode = isMode(raw) ? raw : 'who';

  return (
    <div className="camera-page">
      <h1>{t('title')}</h1>
      <p className="camera-intro">{t('intro')}</p>
      <Tabs
        label={t('tabs.label')}
        items={[
          { id: 'who', label: t('tabs.who') },
          { id: 'card', label: t('tabs.card') }
        ]}
        value={mode}
        onValueChange={(id) =>
          setParams(isMode(id) && id !== 'who' ? { mode: id } : { mode: 'who' }, { replace: true })
        }
      >
        {(selected) =>
          selected === 'card' ? (
            <Suspense fallback={null}>
              <ReadMyCard />
            </Suspense>
          ) : (
            <WhoIsThis />
          )
        }
      </Tabs>
    </div>
  );
};

export default CameraPage;
