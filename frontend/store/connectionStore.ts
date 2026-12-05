import { create } from 'zustand';
if (typeof window !== 'undefined') {
    window.localStorage.removeItem('optischema-connection-storage');
    window.localStorage.removeItem('optischema_connection');
}

interface ConnectionState {
    isConnected: boolean;
    pool: { min_size: number; max_size: number; size: number; in_use: number; idle: number; pooler: 'none' | 'transaction' } | null;
    observationOnly: boolean;
    outcomeDemo: boolean;
    /** OptiSchema's backend runs in a container, so `localhost` there is not this machine. */
    inContainer: boolean;
    /** Database the live connection uses; the sidebar re-reads its label when this changes. */
    database: string | null;
    host: string | null;
    savedConnectionId: number | null;
    /** Set when OptiSchema moved a "postgres" connection to the database where the workload runs. */
    redirectedFrom: { from: string; share: number } | null;
    connectionString: string | null;
    connectionStatus: 'idle' | 'connecting' | 'connected' | 'error';
    errorMessage: string | null;

    setConnected: (connected: boolean) => void;
    setConnectionString: (connectionString: string) => void;
    setConnectionStatus: (status: 'idle' | 'connecting' | 'connected' | 'error') => void;
    setErrorMessage: (message: string | null) => void;
    syncStatus: () => Promise<void>;
    disconnect: () => void;
}

export const useConnectionStore = create<ConnectionState>((set) => ({
    isConnected: false,
    pool: null,
    observationOnly: false,
    outcomeDemo: false,
    inContainer: false,
    database: null,
    host: null,
    savedConnectionId: null,
    redirectedFrom: null,
    connectionString: null,
    connectionStatus: 'idle',
    errorMessage: null,

    setConnected: (connected) => set({ isConnected: connected }),
    setConnectionString: (connectionString) => set({ connectionString }),
    setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
    setErrorMessage: (errorMessage) => set({ errorMessage }),

    syncStatus: async () => {
        try {
            const apiUrl = import.meta.env.VITE_API_URL || "";
            const res = await fetch(apiUrl + "/api/connection/status");
            if (res.ok) {
                const data = await res.json();
                set({
                    isConnected: data.connected,
                    pool: data.connected ? data.pool ?? null : null,
                    connectionStatus: data.connected ? 'connected' : 'idle',
                    observationOnly: Boolean(data.observation_only),
                    outcomeDemo: Boolean(data.outcome_demo),
                    inContainer: Boolean(data.in_container),
                    database: data.current_config?.database ?? null,
                    host: data.current_config?.host ?? null,
                    savedConnectionId: data.saved_connection_id ?? null,
                    redirectedFrom: data.redirected_from ?? null,
                });
            }
        } catch {
            set({ isConnected: false, pool: null, connectionStatus: 'idle' });
        }
    },

    disconnect: () => set({
        pool: null,
        isConnected: false,
        connectionString: null,
        connectionStatus: 'idle',
        errorMessage: null
    })
}));
