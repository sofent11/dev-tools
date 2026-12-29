import { useDraftState } from './useDraftState';
import { notifyToast } from './notifyToast';
import { useScratchpadStore, type ScratchpadItem, type ScratchpadPayload } from './scratchpadStore';

export interface TextDraft {
  text: string;
  sensitive: boolean;
}

// Keep the retention scope in the same draft as the text. Editing, undo and
// converting a result in place must never implicitly grant durable storage.
export function useScratchpadText(key: string, invalidate?: () => void) {
  const [draft, setDraft] = useDraftState<TextDraft>(key, { text: '', sensitive: false });
  const updateInput = (text: string, sensitive?: boolean) => {
    setDraft(previous => ({ text, sensitive: sensitive ?? previous.sensitive }));
    invalidate?.();
  };
  const load = async (content: ScratchpadPayload['content'], item: ScratchpadItem) => {
    const text = typeof content === 'string' ? content : await new Blob([content]).text();
    updateInput(text, !!item.sensitive);
  };
  const stash = async (payload: Omit<ScratchpadPayload, 'sensitive'>, title: string) => {
    try {
      await useScratchpadStore.getState().addItemAsync({ ...payload, sensitive: draft.sensitive });
      notifyToast({ title: draft.sensitive ? '结果已暂存，仅当前标签页可用' : title, tone: 'success' });
    } catch (error) {
      notifyToast({ title: '暂存箱保存失败', description: (error as Error).message, tone: 'error' });
    }
  };

  return {
    input: draft.text,
    sensitive: draft.sensitive,
    updateInput,
    clear: () => updateInput('', false),
    load,
    stash,
  };
}
