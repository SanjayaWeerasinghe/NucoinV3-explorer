export interface EpochSchedule {
    /** Slots per BABE epoch (from api.consts.babe.epochDuration) */
    slotsPerEpoch: bigint;
    /** Always 0 for Substrate — no warmup period */
    firstNormalEpoch: bigint;
    /** Always 0 for Substrate — no warmup period */
    firstNormalSlot: bigint;
}

/**
 * Get the era index for a given slot
 */
export function getEpochForSlot(epochSchedule: EpochSchedule, slot: bigint): bigint {
    if (epochSchedule.slotsPerEpoch === 0n) return 0n;
    return slot / epochSchedule.slotsPerEpoch;
}

/**
 * Get the first slot in a given era
 */
export function getFirstSlotInEpoch(epochSchedule: EpochSchedule, epoch: bigint): bigint {
    return epoch * epochSchedule.slotsPerEpoch;
}

/**
 * Get the last slot in a given era
 */
export function getLastSlotInEpoch(epochSchedule: EpochSchedule, epoch: bigint): bigint {
    return getFirstSlotInEpoch(epochSchedule, epoch + 1n) - 1n;
}
