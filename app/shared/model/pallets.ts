// The user-facing pallets on the NUC Freedom Chain runtime, keyed by the
// on-chain `section` name Polkadot.js reports for their extrinsics/events
// (the camelCase form of the pallet's `construct_runtime!` type name — see
// runtime/src/lib.rs in sanjaya-production). Mirrors the pallet set surfaced
// in nuc-platform's app nav (src/config/pallets.ts) so labels stay consistent
// across the platform and the explorer.
export type PalletInfo = {
    section: string;
    label: string;
};

export const PALLETS: PalletInfo[] = [
    { label: 'Governance', section: 'simpleGovernance' },
    { label: 'Multicoin', section: 'multiCoin' },
    { label: 'Polling & Voting', section: 'polling' },
    { label: 'Reputation & Trust', section: 'reputation' },
    { label: 'Proof of Reserve', section: 'proofOfReserve' },
    { label: 'Secure Messaging', section: 'messaging' },
    { label: 'P2P Barter Trade', section: 'barter' },
    { label: 'Asset Tokenization', section: 'assetTokenization' },
    { label: 'Digital Notarized Contracts', section: 'digitalNotarizedContract' },
    { label: 'Escrow', section: 'escrow' },
    { label: 'Pre-Consensus Attestation', section: 'fastlane' },
];

export function findPalletBySection(section: string): PalletInfo | undefined {
    return PALLETS.find(p => p.section.toLowerCase() === section.toLowerCase());
}
