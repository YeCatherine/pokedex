import { useEffect, useSyncExternalStore } from 'react';
import { useToast } from '../ui/kit';
import { applyUpdate, getWaitingWorker, subscribeUpdate } from '../../pwa/updates';
import { useT } from '../../i18n';

/**
 * Offers a new release once it has installed: a toast that stays until it
 * is acted on. Reload applies it; closing it keeps the current release,
 * and the new one starts the next time every Pokédex tab has been closed.
 */
const UpdatePrompt = (): null => {
  const waiting = useSyncExternalStore(subscribeUpdate, getWaitingWorker, getWaitingWorker);
  const toast = useToast();
  const t = useT();
  useEffect(() => {
    if (!waiting) return undefined;
    const id = toast.show({
      tone: 'info',
      title: t('update.title'),
      description: t('update.description'),
      action: { label: t('update.reload'), onPress: applyUpdate },
      duration: Number.POSITIVE_INFINITY
    });
    return () => toast.dismiss(id);
  }, [waiting, toast, t]);
  return null;
};

export default UpdatePrompt;
