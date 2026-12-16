import { useEffect, useSyncExternalStore } from 'react';
import { useToast } from '../UI/kit';
import { applyUpdate, getWaitingWorker, subscribeUpdate } from '../../pwa/updates';

/**
 * Offers a new release once it has installed: a toast that stays until it
 * is acted on. Reload applies it; closing it keeps the current release,
 * and the new one starts the next time every Pokédex tab has been closed.
 */
const UpdatePrompt = (): null => {
  const waiting = useSyncExternalStore(subscribeUpdate, getWaitingWorker, getWaitingWorker);
  const toast = useToast();
  useEffect(() => {
    if (!waiting) return undefined;
    const id = toast.show({
      tone: 'info',
      title: 'A new version of the Pokédex is ready',
      description: 'Reload to use it. Your collection stays as it is.',
      action: { label: 'Reload', onPress: applyUpdate },
      duration: Number.POSITIVE_INFINITY
    });
    return () => toast.dismiss(id);
  }, [waiting, toast]);
  return null;
};

export default UpdatePrompt;
