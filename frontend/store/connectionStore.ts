import { create } from 'zustand';
if (typeof window !== 'undefined') {
    window.localStorage.removeItem('optischema-connection-storage');
    window.localStorage.removeItem('optischema_connection');
}

interface ConnectionState {
    isConnected: boolean;
    observationOnly: boolean;
    outcomeDemo: boolean;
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
    observationOnly: false,
    outcomeDemo: false,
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
                    connectionStatus: data.connected ? 'connected' : 'idle',
                    observationOnly: Boolean(data.observation_only),
                    outcomeDemo: Boolean(data.outcome_demo)
                });
            }
        } catch {
            set({ isConnected: false, connectionStatus: 'idle' });
        }
    },

    disconnect: () => set({
        isConnected: false,
        connectionString: null,
        connectionStatus: 'idle',
        errorMessage: null
    })
}));
