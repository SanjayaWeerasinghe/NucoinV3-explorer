'use client';

import { ApiPromise } from '@polkadot/api';
import { createSubstrateApi } from '@utils/substrate-api';
import { useCluster } from '@providers/cluster';
import { ClusterStatus } from '@utils/cluster';
import React, { createContext, useContext, useEffect, useState } from 'react';

interface ApiContextValue {
    api: ApiPromise | null;
    error: string | null;
}

const ApiContext = createContext<ApiContextValue>({ api: null, error: null });

export function ApiProvider({ children }: { children: React.ReactNode }) {
    const { url, status: clusterStatus } = useCluster();
    const [state, setState] = useState<ApiContextValue>({ api: null, error: null });

    useEffect(() => {
        if (clusterStatus !== ClusterStatus.Connected) return;

        let cancelled = false;
        let localApi: ApiPromise | null = null;

        (async () => {
            setState({ api: null, error: null });
            try {
                const api = await createSubstrateApi(url);
                if (cancelled) { api.disconnect(); return; }
                localApi = api;
                setState({ api, error: null });
            } catch (err) {
                if (!cancelled) {
                    setState({ api: null, error: err instanceof Error ? err.message : 'Failed to connect' });
                }
            }
        })();

        return () => {
            cancelled = true;
            localApi?.disconnect();
            setState({ api: null, error: null });
        };
    }, [url, clusterStatus]);

    return <ApiContext.Provider value={state}>{children}</ApiContext.Provider>;
}

export function useApi() {
    return useContext(ApiContext);
}
