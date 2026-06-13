export enum ClusterStatus {
    Connected,
    Connecting,
    Failure,
}

export enum Cluster {
    Mainnet,
    Staging,
    Local,
    Dev,
    Custom,
}

export const CLUSTERS = [Cluster.Mainnet, Cluster.Staging, Cluster.Local, Cluster.Dev, Cluster.Custom];

export function clusterSlug(cluster: Cluster): string {
    switch (cluster) {
        case Cluster.Mainnet:
            return 'mainnet';
        case Cluster.Staging:
            return 'staging';
        case Cluster.Local:
            return 'local';
        case Cluster.Dev:
            return 'dev';
        case Cluster.Custom:
            return 'custom';
    }
}

export function clusterName(cluster: Cluster): string {
    switch (cluster) {
        case Cluster.Mainnet:
            return 'NRA Freedom Mainnet';
        case Cluster.Staging:
            return 'NRA Freedom Staging';
        case Cluster.Local:
            return 'Local Testnet';
        case Cluster.Dev:
            return 'Dev';
        case Cluster.Custom:
            return 'Custom';
    }
}

// Default RPC endpoints — override via env vars for production deploys
export const MAINNET_URL = 'wss://rpc.nra-freedom.network';
export const STAGING_URL = 'wss://rpc-staging.nra-freedom.network';
export const LOCAL_URL = 'ws://localhost:9944';
export const DEV_URL = 'ws://localhost:9944';

export function clusterUrl(cluster: Cluster, customUrl: string): string {
    switch (cluster) {
        case Cluster.Mainnet:
            return process.env.NEXT_PUBLIC_MAINNET_RPC_URL ?? MAINNET_URL;
        case Cluster.Staging:
            return process.env.NEXT_PUBLIC_STAGING_RPC_URL ?? STAGING_URL;
        case Cluster.Local:
            return process.env.NEXT_PUBLIC_LOCAL_RPC_URL ?? LOCAL_URL;
        case Cluster.Dev:
            return process.env.NEXT_PUBLIC_DEV_RPC_URL ?? DEV_URL;
        case Cluster.Custom:
            return customUrl;
    }
}

export function serverClusterUrl(cluster: Cluster, customUrl: string): string {
    switch (cluster) {
        case Cluster.Mainnet:
            return process.env.MAINNET_RPC_URL ?? MAINNET_URL;
        case Cluster.Staging:
            return process.env.STAGING_RPC_URL ?? STAGING_URL;
        case Cluster.Local:
            return process.env.LOCAL_RPC_URL ?? LOCAL_URL;
        case Cluster.Dev:
            return process.env.DEV_RPC_URL ?? DEV_URL;
        case Cluster.Custom:
            return customUrl;
    }
}

export function clusterFromSlug(slug: string): Cluster | null {
    return CLUSTERS.find(c => clusterSlug(c) === slug) ?? null;
}

export const DEFAULT_CLUSTER = Cluster.Dev;
