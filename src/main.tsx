import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getSupabaseClient } from '@adapters/supabase/supabaseClient';
import { SupabaseSyncAdapter } from '@adapters/supabase/supabaseSyncAdapter';
import { IndexedDbStorageAdapter } from '@adapters/web/indexedDbStorage';
import { WebScannerAdapter } from '@adapters/web/webScannerAdapter';
import { WebSpeechAdapter } from '@adapters/web/webSpeechAdapter';
import { LedgerService } from '@application/ledgerService';
import { App } from '@ui/App';
import '@ui/styles/tokens.css';

const supabaseClient = getSupabaseClient();
const syncAdapter = supabaseClient ? new SupabaseSyncAdapter(supabaseClient) : undefined;
const storageAdapter = new IndexedDbStorageAdapter();
const speechAdapter = new WebSpeechAdapter();
const scannerAdapter = new WebScannerAdapter();

const ledgerService = new LedgerService({
  storage: storageAdapter,
  sync: syncAdapter,
  nowIso: () => new Date().toISOString(),
  generateId: () => crypto.randomUUID(),
});

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found.');
}

createRoot(rootEl).render(
  <StrictMode>
    <App
      service={ledgerService}
      sync={syncAdapter}
      speech={speechAdapter}
      scanner={scannerAdapter}
    />
  </StrictMode>,
);
