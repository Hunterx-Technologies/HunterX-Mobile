// Paid quests are bought through RevenueCat (react-native-purchases).
//
//   buyQuest(taskId)
//     1. POST /purchases          → which product to buy (quest_unlock_<period>_<price>)
//     2. RevenueCat purchase       (logged in as the app_user_id the backend
//                                   gave — e.g. uat_7 — so it and the webhook
//                                   can find the payment)
//     3. POST /purchases/verify   → backend asks RevenueCat, unlocks the quest
//
// RevenueCat finishes / consumes the store transaction itself. If the app
// dies between 2 and 3, RevenueCat's NON_RENEWING_PURCHASE webhook unlocks
// the quest server-side instead.
//
// Sandbox: in __DEV__ builds with EXPO_PUBLIC_REVENUECAT_TEST_STORE_KEY set,
// purchases go to RevenueCat's Test Store — a fake payment sheet with
// success / failure / cancel buttons, no App Store or Play setup needed.
// The backend accepts sandbox purchases only while IAP_ALLOW_SANDBOX=true.
import { Platform } from 'react-native';
import type * as RNPurchases from 'react-native-purchases';

import { env } from '@/config/env';
import { getApiErrorCode } from '@/services/api/errors';
import {
  PURCHASE_ERROR,
  startQuestCheckout,
  verifyQuestPurchase,
  type StorePlatform,
  type VerifiedQuestPurchase,
} from '@/services/api/purchases.service';

export type QuestPurchaseErrorCode =
  | 'cancelled'
  | 'unavailable' // no SDK key / native module (Expo Go, old dev build)
  | 'product_missing' // product not set up in RevenueCat / the store
  | 'pending' // Android "pay later" / Ask to Buy — unlocks when the payment clears
  | 'busy'
  | 'store'
  | 'verify';

export class QuestPurchaseError extends Error {
  constructor(public code: QuestPurchaseErrorCode, message: string, public apiCode?: string | null) {
    super(message);
  }
}

type Sdk = typeof RNPurchases;
let sdk: Sdk | null | undefined;
function loadSdk(): Sdk | null {
  if (sdk === undefined) {
    try {
      // Lazy, so a dev build made before the native module was added still runs.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      sdk = require('react-native-purchases') as Sdk;
    } catch {
      sdk = null;
    }
  }
  return sdk;
}

const platform: StorePlatform | null =
  Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : null;

/** Test Store only in __DEV__; the SDK crashes release builds configured with it. */
function apiKey(): string {
  if (__DEV__ && env.revenueCatTestStoreKey) return env.revenueCatTestStoreKey;
  return platform === 'ios' ? env.revenueCatIosKey : platform === 'android' ? env.revenueCatAndroidKey : '';
}

export const isTestStore = () => __DEV__ && !!env.revenueCatTestStoreKey;

let configuredFor: string | null = null;

/** Configures RevenueCat for this customer (first call) or switches to them (logIn). */
async function ensureConfigured(appUserId: string): Promise<Sdk> {
  const lib = loadSdk();
  const key = apiKey();
  if (!lib || !platform || !key) {
    throw new QuestPurchaseError('unavailable', 'In-app purchases are not set up on this build.');
  }
  const Purchases = lib.default;
  try {
    if (configuredFor === null) {
      if (__DEV__) Purchases.setLogLevel(lib.LOG_LEVEL.DEBUG);
      Purchases.configure({ apiKey: key, appUserID: appUserId });
      configuredFor = appUserId;
    } else if (configuredFor !== appUserId) {
      await Purchases.logIn(appUserId);
      configuredFor = appUserId;
    }
  } catch {
    throw new QuestPurchaseError('unavailable', 'Could not connect to the store.');
  }
  return lib;
}

let busy = false;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The backend confirms with RevenueCat; retried briefly if RevenueCat hasn't caught up. */
async function verifyWithRetry(body: Parameters<typeof verifyQuestPurchase>[0]): Promise<VerifiedQuestPurchase> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await verifyQuestPurchase(body);
    } catch (err) {
      const code = getApiErrorCode(err);
      const retryable = code === PURCHASE_ERROR.PURCHASE_NOT_FOUND || code === PURCHASE_ERROR.STORE_UNAVAILABLE || code === null;
      if (!retryable || attempt >= 3) throw err;
      await sleep(1500 * (attempt + 1));
    }
  }
}

function verifyErrorMessage(apiCode: string | null): string {
  switch (apiCode) {
    case PURCHASE_ERROR.PAID_NOT_GRANTED:
      return 'This quest went off sale before your payment arrived. Contact support for a refund.';
    case PURCHASE_ERROR.SANDBOX_NOT_ALLOWED:
      return 'Test purchases are not accepted on this server.';
    case PURCHASE_ERROR.TRANSACTION_ALREADY_USED:
      return 'This payment was already used.';
    default:
      return "Payment received, but we couldn't confirm it yet. Your quest will unlock shortly.";
  }
}

/** Buys a paid quest; resolves once the backend has unlocked it. */
export async function buyQuest(taskId: string): Promise<VerifiedQuestPurchase> {
  if (busy) throw new QuestPurchaseError('busy', 'A purchase is already in progress.');
  busy = true;
  try {
    if (!loadSdk() || !platform || !apiKey()) {
      throw new QuestPurchaseError('unavailable', 'In-app purchases are not set up on this build.');
    }
    const checkout = await startQuestCheckout(taskId, platform);
    const lib = await ensureConfigured(checkout.app_user_id);
    const Purchases = lib.default;

    const products = await Purchases.getProducts(
      [checkout.product_id],
      lib.PRODUCT_CATEGORY.NON_SUBSCRIPTION,
    ).catch(() => []);
    const product = products.find((p) => p.identifier === checkout.product_id);
    if (!product) {
      throw new QuestPurchaseError('product_missing', `Product "${checkout.product_id}" is not set up in RevenueCat yet.`);
    }

    let transactionId: string;
    try {
      const result = await Purchases.purchaseStoreProduct(product);
      if (!result.transaction?.transactionIdentifier) {
        throw new QuestPurchaseError('store', 'The store did not return a transaction.');
      }
      transactionId = result.transaction.transactionIdentifier;
    } catch (err) {
      if (err instanceof QuestPurchaseError) throw err;
      const e = err as { code?: string; message?: string; userCancelled?: boolean | null };
      const C = lib.PURCHASES_ERROR_CODE;
      if (e.userCancelled || e.code === C.PURCHASE_CANCELLED_ERROR) {
        throw new QuestPurchaseError('cancelled', 'Purchase cancelled.');
      }
      if (e.code === C.PAYMENT_PENDING_ERROR) {
        throw new QuestPurchaseError('pending', 'Your payment is pending. The quest unlocks once it goes through.');
      }
      if (e.code === C.PRODUCT_NOT_AVAILABLE_FOR_PURCHASE_ERROR) {
        throw new QuestPurchaseError('product_missing', 'This quest is not available in the store yet.');
      }
      throw new QuestPurchaseError('store', e.message || 'The store could not complete the purchase.');
    }

    try {
      return await verifyWithRetry({
        product_id: checkout.product_id,
        transaction_id: transactionId,
        purchase_id: checkout.purchase_id,
      });
    } catch (err) {
      const apiCode = getApiErrorCode(err);
      throw new QuestPurchaseError('verify', verifyErrorMessage(apiCode), apiCode);
    }
  } finally {
    busy = false;
  }
}
