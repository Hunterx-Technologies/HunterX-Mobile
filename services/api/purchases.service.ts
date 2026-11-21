import type { ApiResponse } from '@/types/api';

import { apiClient } from './client';

export type StorePlatform = 'ios' | 'android';

/** POST /purchases — an open checkout for a paid quest. */
export interface QuestCheckout {
  purchase_id: string;
  task_id: string;
  /** RevenueCat / store product to buy, e.g. quest_unlock_weekly_499. */
  product_id: string;
  /** RevenueCat customer to buy as — <env prefix><user id>, e.g. uat_7. */
  app_user_id: string;
  amount: number;
  currency: string;
}

/** POST /purchases/verify — RevenueCat confirmed the payment and the quest is unlocked. */
export interface VerifiedQuestPurchase {
  purchase_id: string;
  task_id: string;
  status: 'PAID';
  access_start: string | null;
  access_end: string | null;
  /** Paid with the Test Store or a sandbox / tester account. */
  sandbox: boolean;
}

/** error.code values from POST /purchases/verify. */
export const PURCHASE_ERROR = {
  INVALID_RECEIPT: 'INVALID_RECEIPT',
  SANDBOX_NOT_ALLOWED: 'SANDBOX_NOT_ALLOWED',
  TRANSACTION_ALREADY_USED: 'TRANSACTION_ALREADY_USED',
  NO_PENDING_PURCHASE: 'NO_PENDING_PURCHASE',
  /** RevenueCat hasn't recorded it yet — retry; the webhook also unlocks it. */
  PURCHASE_NOT_FOUND: 'PURCHASE_NOT_FOUND',
  STORE_UNAVAILABLE: 'STORE_UNAVAILABLE',
  IAP_NOT_CONFIGURED: 'IAP_NOT_CONFIGURED',
  /** Paid, but the quest went off sale before the payment arrived. */
  PAID_NOT_GRANTED: 'PAID_NOT_GRANTED',
} as const;

export async function startQuestCheckout(taskId: string, platform: StorePlatform): Promise<QuestCheckout> {
  const { data } = await apiClient.post<ApiResponse<QuestCheckout>>('/purchases', {
    task_id: taskId,
    platform,
  });
  if (!data.success) {
    throw new Error(data.error?.message || 'Could not start checkout');
  }
  return data.data;
}

export async function verifyQuestPurchase(body: {
  product_id: string;
  transaction_id: string;
  purchase_id?: string;
}): Promise<VerifiedQuestPurchase> {
  const { data } = await apiClient.post<ApiResponse<VerifiedQuestPurchase>>('/purchases/verify', body);
  if (!data.success) {
    throw new Error(data.error?.message || 'Could not verify the purchase');
  }
  return data.data;
}
