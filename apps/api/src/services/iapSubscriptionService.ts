import { logger } from '../lib/logger';
import { google, type androidpublisher_v3 } from 'googleapis';
import { JWT } from 'google-auth-library';
import * as path from 'path';
import {
  normalizeGoogleServiceAccount,
  parseGoogleServiceAccountJson,
} from './google/googleServiceAccount';

export type GoogleOrderEvidence = {
  amountCents?: number;
  currency?: string;
  periodEnd?: Date;
};

const GOOGLE_PLAY_REQUEST_TIMEOUT_MS = 30_000;

function googleMoney(total?: androidpublisher_v3.Schema$Money | null) {
  const currency = total?.currencyCode;
  if (!total || !currency || !/^[A-Z]{3}$/.test(currency)) return;
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency })
    .resolvedOptions().maximumFractionDigits ?? 2;
  const amountCents = Math.round((Number(total.units ?? 0) + (total.nanos ?? 0) / 1e9) * 10 ** digits);
  if (Number.isSafeInteger(amountCents) && amountCents >= 0 && amountCents <= 2_147_483_647) {
    return { amountCents, currency };
  }
}

export class IapSubscriptionService {
  private auth: JWT | null = null;

  private createPublisher() {
    return google.androidpublisher({
      version: 'v3',
      auth: this.auth ?? undefined,
      timeout: GOOGLE_PLAY_REQUEST_TIMEOUT_MS,
    });
  }

  constructor() {
    this.initializeAuth();
  }

  private initializeAuth() {
    try {
      const serviceAccountPath = process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      const serviceAccountJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

      let serviceAccount =
        serviceAccountJson && serviceAccountJson.trim()
          ? parseGoogleServiceAccountJson(serviceAccountJson)
          : null;

      if (!serviceAccount && serviceAccountPath && serviceAccountPath.trim()) {
        const resolvedPath = path.isAbsolute(serviceAccountPath)
          ? serviceAccountPath
          : path.resolve(process.cwd(), serviceAccountPath);
        serviceAccount = normalizeGoogleServiceAccount(require(resolvedPath));
      }

      if (serviceAccount) {
        this.auth = new JWT({
          email: serviceAccount.client_email,
          key: serviceAccount.private_key,
          scopes: ['https://www.googleapis.com/auth/androidpublisher'],
        });
      } else {
        logger.warn('Google service account not configured. Google Play verification won\'t work.');
      }
    } catch (error) {
      logger.error('Error initializing Google auth:', error);
    }
  }

  /** The product behind a token. Needed when a notification does not name it. */
  async getGoogleSubscriptionProductId(
    packageName: string,
    purchaseToken: string,
  ): Promise<string> {
    if (!this.auth) {
      throw new Error('Google Play API not configured');
    }

    const androidpublisher = this.createPublisher();
    const response = await androidpublisher.purchases.subscriptionsv2.get({
      packageName,
      token: purchaseToken,
    });
    const productId = response.data.lineItems?.[0]?.productId;
    if (!productId) {
      throw new Error('Google Play subscription has no product ID');
    }
    return productId;
  }

  async isGoogleSingleQuantityProduct(packageName: string, productId: string): Promise<boolean> {
    if (!this.auth) return false;
    try {
      const { data } = await this.createPublisher().monetization.onetimeproducts.get(
        { packageName, productId }, { timeout: 5000 },
      );
      const buyOptions = data.purchaseOptions?.flatMap(({ buyOption }) => buyOption ? [buyOption] : []);
      return data.productId === productId
        && !!buyOptions?.length
        && buyOptions.every((option) => option.multiQuantityEnabled !== true);
    } catch (error) {
      logger.warn('Google Play purchase options unavailable', { productId, error: this.getErrorMessage(error) });
      return false;
    }
  }

  async getOrderEvidence(packageName: string, orderId: string, productId: string): Promise<GoogleOrderEvidence | undefined> {
    if (!this.auth) return;
    try {
      const { data } = await this.createPublisher().orders.get({ packageName, orderId }, { timeout: 5000 });
      const line = data.lineItems?.find((item) => item.productId === productId);
      const end = line?.subscriptionDetails?.servicePeriodEndTime;
      const timestamp = end ? Date.parse(end) : NaN;
      const periodEnd = Number.isFinite(timestamp) ? new Date(timestamp) : undefined;
      return { ...googleMoney(line?.total), periodEnd };
    } catch (error) {
      logger.warn('Google Play order details unavailable', { orderId, error: this.getErrorMessage(error) });
      return undefined;
    }
  }

  /** The order snapshot contains cumulative successful refunds; an RTDN has no monetary amount. */
  async getPartialRefundTotal(packageName: string, orderId: string, productId: string, purchaseToken: string) {
    if (!this.auth) return;
    const { data } = await this.createPublisher().orders.get({ packageName, orderId }, { timeout: 5000 });
    const [line] = data.lineItems ?? [];
    if (data.orderId !== orderId || data.purchaseToken !== purchaseToken
      || data.lineItems?.length !== 1 || line?.productId !== productId) return;
    const paid = googleMoney(line.total);
    if (!paid) return;
    const completed = data.orderHistory?.partialRefundEvents?.filter((event) => event.state === 'PROCESSED_SUCCESSFULLY');
    if (!completed?.length) return;
    let amountCents = 0;
    for (const event of completed) {
      const money = googleMoney(event.refundDetails?.total);
      if (!money || money.currency !== paid.currency) return;
      amountCents += money.amountCents;
    }
    if (Number.isSafeInteger(amountCents) && amountCents <= paid.amountCents) {
      return { amountCents, currency: paid.currency };
    }
  }

  /** The v1 order ID can identify a failed renewal attempt. */
  private async getGoogleLatestSuccessfulOrderId(
    packageName: string,
    purchaseToken: string,
    productId: string,
  ): Promise<string | undefined> {
    if (!this.auth) return;
    const { data } = await this.createPublisher().purchases.subscriptionsv2.get(
      { packageName, token: purchaseToken },
      { timeout: 5000 },
    );
    return data.lineItems?.find((item) => item.productId === productId)?.latestSuccessfulOrderId ?? undefined;
  }

  async verifyGoogleReceipt(
    packageName: string,
    productId: string,
    purchaseToken: string
  ): Promise<any> {
    try {
      if (!this.auth) {
        return {
          error: true,
          message: 'Google Play API not configured',
        };
      }

      const androidpublisher = this.createPublisher();

      // Try as subscription first
      let subscriptionLookupError: unknown;
      let subscriptionResponse: any;
      try {
        subscriptionResponse = await androidpublisher.purchases.subscriptions.get({
          packageName,
          subscriptionId: productId,
          token: purchaseToken,
        });
      } catch (subscriptionError) {
        subscriptionLookupError = subscriptionError;
      }

      if (subscriptionResponse) {
        const responseData = { ...subscriptionResponse.data };

        if (responseData.paymentState === 0 || responseData.paymentState === 3 || responseData.cancelReason === 1) {
          responseData.orderId = await this.getGoogleLatestSuccessfulOrderId(packageName, purchaseToken, productId)
            .catch((error: unknown) => {
              logger.warn('Google Play successful order unavailable', { productId, error: this.getErrorMessage(error) });
              return undefined;
            });
        }

        return {
          ...responseData,
          kind: 'androidpublisher#subscriptionPurchase',
          orderEvidence: responseData.orderId && responseData.paymentState === 1
            ? await this.getOrderEvidence(packageName, responseData.orderId, productId)
            : undefined,
        };
      }

      // If subscription fails, try as product (one-time purchase)
      try {
        const response = await androidpublisher.purchases.products.get({
          packageName,
          productId,
          token: purchaseToken,
        });

        return {
          ...response.data,
          kind: 'androidpublisher#productPurchase',
          orderEvidence: response.data.orderId && response.data.purchaseState === 0
            ? await this.getOrderEvidence(packageName, response.data.orderId, productId)
            : undefined,
        };
      } catch (productError) {
        logger.error('Google Play verification failed for both subscription and product:', {
          subscriptionError: this.getErrorMessage(subscriptionLookupError),
          productError: this.getErrorMessage(productError),
        });

        return {
          error: true,
          message: 'Purchase not found or invalid',
          // Google drops purchases some time after they end. Anything else may
          // be an outage, so callers retry it.
          ...(this.isGone(subscriptionLookupError) && this.isGone(productError) ? { gone: true } : {}),
        };
      }
    } catch (error) {
      logger.error('Google Play API error:', error);
      return {
        error: true,
        message: (error as Error).message,
      };
    }
  }

  async finalizeGoogleProductPurchase(
    packageName: string,
    productId: string,
    purchaseToken: string,
    isConsumable: boolean,
  ): Promise<{ acknowledged: boolean; consumed: boolean }> {
    if (!this.auth) {
      throw new Error('Google Play API not configured');
    }

    const androidpublisher = this.createPublisher();
    const response = await androidpublisher.purchases.products.get({
      packageName,
      productId,
      token: purchaseToken,
    });

    return this.finalizeVerifiedGoogleProductPurchase(
      androidpublisher,
      packageName,
      productId,
      purchaseToken,
      response.data,
      isConsumable,
    );
  }

  /** Called after the verified token is committed to its owner. */
  async finalizeGoogleSubscriptionPurchase(
    packageName: string,
    subscriptionId: string,
    purchaseToken: string,
  ): Promise<boolean> {
    if (!this.auth) throw new Error('Google Play API not configured');
    const androidpublisher = this.createPublisher();
    const { data: purchaseData } = await androidpublisher.purchases.subscriptions.get({
      packageName, subscriptionId, token: purchaseToken,
    });
    if (purchaseData.acknowledgementState !== 0) {
      return false;
    }

    if (purchaseData.paymentState === 0) {
      logger.warn(`Skipping Google Play subscription acknowledgement while payment is pending: ${subscriptionId}`);
      return false;
    }

    await androidpublisher.purchases.subscriptions.acknowledge({
      packageName,
      subscriptionId,
      token: purchaseToken,
    });

    return true;
  }

  private async finalizeVerifiedGoogleProductPurchase(
    androidpublisher: any,
    packageName: string,
    productId: string,
    purchaseToken: string,
    purchaseData: any,
    isConsumable: boolean,
  ): Promise<{ acknowledged: boolean; consumed: boolean }> {
    if (purchaseData.purchaseState !== 0) {
      return { acknowledged: false, consumed: false };
    }
    if ((purchaseData.quantity ?? 1) !== 1) {
      throw new Error('Google Play purchase requires single-quantity fulfillment');
    }

    if (isConsumable) {
      if (purchaseData.consumptionState === 1) {
        return { acknowledged: false, consumed: false };
      }

      await androidpublisher.purchases.products.consume({
        packageName,
        productId,
        token: purchaseToken,
      });

      return { acknowledged: false, consumed: true };
    }

    if (purchaseData.acknowledgementState !== 0) {
      return { acknowledged: false, consumed: false };
    }

    await androidpublisher.purchases.products.acknowledge({
      packageName,
      productId,
      token: purchaseToken,
    });

    return { acknowledged: true, consumed: false };
  }

  private isGone(error: unknown): boolean {
    const { code, status } = error as { code?: unknown; status?: unknown };
    return Number(status ?? code) === 410;
  }

  private getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
