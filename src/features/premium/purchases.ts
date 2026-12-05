import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Linking, Platform } from 'react-native';
import type { CustomerInfo, PurchasesPackage } from 'react-native-purchases';
import type { Entitlement } from './plan';

/**
 * Store purchases through RevenueCat. The SDK is a native module that exists only in development and store builds,
 * and it is configured only when the platform's public SDK key is set (EXPO_PUBLIC_REVENUECAT_IOS_KEY /
 * EXPO_PUBLIC_REVENUECAT_ANDROID_KEY). Everywhere else (Expo Go, keys not set yet) `storeAvailable()` is false and the
 * paywall says purchases are unavailable instead of crashing.
 *
 * The RevenueCat app user id is the account id, so the backend's webhook can credit the right account.
 */
type Sdk = typeof import('react-native-purchases').default;

export const ENTITLEMENT_ID = process.env.EXPO_PUBLIC_REVENUECAT_ENTITLEMENT ?? 'premium';
const apiKey = Platform.select({
  ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
  android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
})?.trim() || null;

let sdk: Sdk | null | undefined;
function getSdk(): Sdk | null {
  if (sdk !== undefined) return sdk;
  if (!apiKey || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return (sdk = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    sdk = (require('react-native-purchases') as typeof import('react-native-purchases')).default;
  } catch {
    sdk = null;
  }
  return sdk;
}

export const storeAvailable = () => !!getSdk();

/** The SDK can be configured only once per app run; after that, accounts switch with logIn/logOut. */
let configured = false;
let configuredFor: string | null = null;

/** Configures the SDK for the signed-in account (or switches its user). Returns false when purchases are unavailable. */
export async function connectStore(userId: string, onChange: (entitlement: Entitlement) => void): Promise<() => void> {
  const Purchases = getSdk();
  if (!Purchases) return () => undefined;
  try {
    if (!configured) {
      Purchases.configure({ apiKey: apiKey!, appUserID: userId });
      configured = true;
      configuredFor = userId;
    } else if (configuredFor !== userId) {
      // After sign-out the SDK is anonymous: logIn links it back to the account and fetches its entitlements.
      await Purchases.logIn(userId);
      configuredFor = userId;
    }
  } catch {
    return () => undefined;
  }
  const listener = (info: CustomerInfo) => onChange(entitlementOf(info));
  Purchases.addCustomerInfoUpdateListener(listener);
  void Purchases.getCustomerInfo().then(listener, () => undefined);
  return () => { Purchases.removeCustomerInfoUpdateListener(listener); };
}

/** On sign-out the device stops acting for the account (purchases made later can't land on it by mistake). */
export async function disconnectStore() {
  const Purchases = getSdk();
  if (!Purchases || !configured || configuredFor === null) return;
  try {
    if (!(await Purchases.isAnonymous())) await Purchases.logOut();
  } catch {
    // Already anonymous.
  }
  configuredFor = null;
}

export function entitlementOf(info: CustomerInfo): Entitlement {
  const active = info.entitlements.active[ENTITLEMENT_ID];
  return active
    ? { active: true, expiresAt: active.expirationDate, productId: active.productIdentifier, willRenew: active.willRenew }
    : { active: false, expiresAt: null, productId: null, willRenew: false };
}

export type PlanPeriod = 'monthly' | 'yearly';
export type StorePlan = {
  period: PlanPeriod;
  price: number;
  priceString: string;
  currencyCode: string;
  /** Yearly plans: the price spread over 12 months, formatted by the store. */
  perMonthString: string | null;
  /** Free trial length in days, when the store offers one to this account. */
  trialDays: number | null;
  pkg: PurchasesPackage;
};

const DAYS: Record<string, number> = { DAY: 1, WEEK: 7, MONTH: 30, YEAR: 365 };

function toPlan(period: PlanPeriod, pkg: PurchasesPackage): StorePlan {
  const product = pkg.product;
  const intro = product.introPrice;
  const trialDays = intro && intro.price === 0 ? intro.periodNumberOfUnits * (DAYS[intro.periodUnit] ?? 1) * Math.max(1, intro.cycles) : null;
  return {
    period, price: product.price, priceString: product.priceString, currencyCode: product.currencyCode,
    perMonthString: period === 'yearly' ? product.pricePerMonthString : null, trialDays, pkg,
  };
}

/** The current offering's monthly and yearly packages (either may be missing if not set up in RevenueCat). */
export async function loadPlans(): Promise<Partial<Record<PlanPeriod, StorePlan>>> {
  const Purchases = getSdk();
  if (!Purchases) return {};
  const offering = (await Purchases.getOfferings()).current;
  const plans: Partial<Record<PlanPeriod, StorePlan>> = {};
  if (offering?.monthly) plans.monthly = toPlan('monthly', offering.monthly);
  if (offering?.annual) plans.yearly = toPlan('yearly', offering.annual);
  return plans;
}

/**
 * Why no plan could be shown, in plain technical terms (RevenueCat error code and message, or what the offering
 * actually contains). Shown in small print under the "plans unavailable" banner so a misconfigured store or dashboard
 * can be diagnosed from a TestFlight build. Contains no personal data.
 */
export async function diagnosePlans(error: unknown): Promise<string> {
  if (error) {
    const value = error as { code?: unknown; readableErrorCode?: unknown; message?: unknown; underlyingErrorMessage?: unknown };
    return [value.code, value.readableErrorCode, value.message, value.underlyingErrorMessage]
      .filter(part => part !== undefined && part !== null && part !== '').map(String).join(' · ') || String(error);
  }
  const Purchases = getSdk();
  if (!Purchases) return 'sdk: not configured';
  try {
    const offerings = await Purchases.getOfferings();
    const all = Object.values(offerings.all);
    if (!offerings.current) {
      return all.length
        ? `no current offering · offerings: ${all.map(item => `${item.identifier}(${item.availablePackages.length})`).join(', ')}`
        : 'no offerings returned (products could not be fetched from the store, or none are attached to an offering)';
    }
    const packages = offerings.current.availablePackages;
    if (!packages.length) return `offering "${offerings.current.identifier}" has no packages with store products`;
    return `offering "${offerings.current.identifier}" has no Monthly/Annual package · packages: ${packages
      .map(item => `${item.packageType}:${item.product.identifier}`).join(', ')}`;
  } catch (failure) {
    return diagnosePlans(failure);
  }
}

export class PurchaseCancelled extends Error {
  constructor() { super('purchase_cancelled'); }
}

const cancelled = (error: unknown) => {
  const value = error as { userCancelled?: boolean | null; code?: string } | null;
  return !!value && (value.userCancelled === true || value.code === '1');
};

export async function purchase(plan: StorePlan): Promise<Entitlement> {
  const Purchases = getSdk();
  if (!Purchases) throw new Error('store_unavailable');
  try {
    const result = await Purchases.purchasePackage(plan.pkg);
    return entitlementOf(result.customerInfo);
  } catch (error) {
    if (cancelled(error)) throw new PurchaseCancelled();
    throw error;
  }
}

export async function restore(): Promise<Entitlement> {
  const Purchases = getSdk();
  if (!Purchases) throw new Error('store_unavailable');
  return entitlementOf(await Purchases.restorePurchases());
}

/** Opens the platform's subscription management (cancel, change plan). */
export async function manageSubscription() {
  const Purchases = getSdk();
  if (Purchases) {
    try { await Purchases.showManageSubscriptions(); return; } catch { /* fall back to the store page */ }
  }
  await Linking.openURL(Platform.OS === 'ios' ? 'https://apps.apple.com/account/subscriptions' : 'https://play.google.com/store/account/subscriptions');
}
