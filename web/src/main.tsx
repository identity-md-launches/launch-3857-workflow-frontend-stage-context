import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { WagmiProvider } from 'wagmi';
import { App } from './App';
import { loadRuntime } from './config';
import './styles.css';
import { createWagmi } from './wagmi';

const root = createRoot(document.getElementById('root')!);

async function start() {
  try {
    const runtime = await loadRuntime();
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10_000 } } });
    root.render(
      <WagmiProvider config={createWagmi(runtime)}>
        <QueryClientProvider client={queries}><App runtime={runtime} /></QueryClientProvider>
      </WagmiProvider>,
    );
  } catch (error) {
    root.render(
      <main className="boot" role="alert">
        <h1>Unable to load the contract details</h1>
        <p>{error instanceof Error ? error.message : 'A file is missing'}. Nothing can be read or claimed until this loads.</p>
        <button type="button" className="primary" onClick={() => void start()}>Try again</button>
      </main>,
    );
  }
}
void start();
