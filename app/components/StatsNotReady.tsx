import { useCluster } from '@providers/cluster';
import { useStatsProvider } from '@providers/stats/nucChainStats';
import React from 'react';
import { RefreshCw } from 'react-feather';

import { Button } from '@/app/components/shared/ui/button';
import { CardBody } from '@/app/shared/ui/Card';

const CLUSTER_STATS_TIMEOUT = 10000;

export function StatsNotReady({ error }: { error: boolean }) {
    const { setTimedOut, retry, active } = useStatsProvider();
    const { cluster } = useCluster();

    React.useEffect(() => {
        let timedOut: NodeJS.Timeout;
        if (!error) {
            timedOut = setTimeout(setTimedOut, CLUSTER_STATS_TIMEOUT);
        }
        return () => {
            if (timedOut) clearTimeout(timedOut);
        };
    }, [setTimedOut, cluster, error]);

    if (error || !active) {
        return (
            <CardBody ui="dashkit" className="e-flex e-flex-col e-items-center e-justify-center e-gap-3 e-py-10">
                <svg
                    className="e-text-red-500"
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <Button ui="dashkit" variant="white" size="sm" onClick={retry}>
                    <RefreshCw className="e-mr-1.5" size={13} />
                    Retry
                </Button>
            </CardBody>
        );
    }

    return (
        <CardBody ui="dashkit" className="e-flex e-items-center e-justify-center e-py-10">
            <svg
                className="e-animate-spin e-text-accent-700"
                width="32"
                height="32"
                viewBox="0 0 32 32"
                fill="none"
                aria-label="Loading"
            >
                <circle cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="3" strokeOpacity="0.2" />
                <path d="M16 3a13 13 0 0 1 13 13" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
        </CardBody>
    );
}
