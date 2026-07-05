import { ApiPromise, WsProvider } from '@polkadot/api';

/**
 * Creates a Substrate ApiPromise while suppressing the harmless
 * "RPC methods not decorated" warnings that appear for newer unstable
 * JSON-RPC spec methods (chainHead_v1_*, chainSpec_v1_*, etc.) that the
 * node advertises but @polkadot/api does not yet have type bindings for.
 */
export async function createSubstrateApi(url: string): Promise<ApiPromise> {
    const provider = new WsProvider(url);

    const _warn = console.warn;
    const _log = console.log;
    const suppress = (...args: unknown[]) => {
        const msg = typeof args[0] === 'string' ? args[0] : '';
        if (msg.includes('RPC methods not decorated')) return;
        _warn.apply(console, args);
    };

    console.warn = suppress;
    // polkadot/api routes some init messages through console.log too
    console.log = (...args: unknown[]) => {
        const msg = typeof args[0] === 'string' ? args[0] : '';
        if (msg.includes('RPC methods not decorated')) return;
        _log.apply(console, args);
    };

    try {
        return await ApiPromise.create({ provider });
    } finally {
        console.warn = _warn;
        console.log = _log;
    }
}
